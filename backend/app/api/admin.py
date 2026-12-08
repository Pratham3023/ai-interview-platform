"""
Admin API: platform analytics, user management, the question bank, coding
and AI health monitors, the leaderboard and platform settings.

Every route requires an admin (see auth.require_admin). Aggregation is done in
Python over projected documents, so it behaves the same on MongoDB and on the
local fallback database.
"""

import json
import re
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field

from app.api.auth import require_admin, user_role
from app.config import settings
from app.database import get_mongo_db
from app.services import ai_metrics, app_settings

router = APIRouter(prefix="/api/admin", tags=["admin"])

PHASES = ["aptitude_mcq", "role_mcq", "adaptive", "coding"]
PHASE_LABEL = {"aptitude_mcq": "Aptitude", "role_mcq": "Role", "adaptive": "Follow-ups", "coding": "Coding"}
PHASE_SCORE = {"aptitude_mcq": "aptitude_score", "role_mcq": "role_mcq_score", "adaptive": "adaptive_score", "coding": "coding_score"}

SESSION_FIELDS = {
    "user_id": 1, "job_role": 1, "status": 1, "created_at": 1, "completed_at": 1,
    "overall_score": 1, "aptitude_score": 1, "role_mcq_score": 1, "adaptive_score": 1, "coding_score": 1,
    "communication_score": 1, "confidence_indicator": 1, "weak_topics": 1, "live_state": 1,
    "answers.phase": 1, "answers.question_type": 1,
}


# ── helpers ───────────────────────────────────────────────────────────────────

def _iso(d: Optional[datetime]) -> Optional[str]:
    return d.isoformat() + "Z" if isinstance(d, datetime) else None


def _pass_mark() -> float:
    return float(app_settings.runtime.get("pass_mark", 60.0))


def _stopped_at(s: Dict[str, Any]) -> str:
    """For an unfinished session: the round the candidate was in when they left."""
    live = s.get("live_state")
    if isinstance(live, str):
        try:
            live = json.loads(live)
        except Exception:
            live = None
    if isinstance(live, dict) and live.get("phase") in PHASES:
        return live["phase"]
    answered = [a.get("phase") for a in s.get("answers", []) if a.get("phase") in PHASES]
    if not answered:
        return "aptitude_mcq"
    last = answered[-1]
    i = PHASES.index(last)
    return PHASES[min(i + 1, len(PHASES) - 1)] if s.get("status") != "completed" else last


def _piston(a: Dict[str, Any]) -> Dict[str, Any]:
    r = a.get("piston_result")
    if isinstance(r, str):
        try:
            r = json.loads(r)
        except Exception:
            try:
                import ast
                r = ast.literal_eval(r)
            except Exception:
                r = {"stdout": r}
    return r if isinstance(r, dict) else {}


def _user_card(u: Dict[str, Any], stats: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": u["_id"],
        "full_name": u.get("full_name", ""),
        "email": u.get("email", ""),
        "role": user_role(u),
        "role_source": "env" if user_role(u) == "admin" and u.get("role") != "admin" else "db",
        "is_active": u.get("is_active", True) is not False,
        "created_at": _iso(u.get("created_at")),
        "last_login": _iso(u.get("last_login")),
        **stats,
    }


async def _session_stats_by_user(db) -> Dict[str, Dict[str, Any]]:
    sessions = await db.sessions.find({}, {"user_id": 1, "status": 1, "overall_score": 1, "created_at": 1}).to_list(None)
    out: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"sessions": 0, "completed": 0, "best": 0.0, "avg": 0.0, "last_active": None, "_scores": []})
    for s in sessions:
        st = out[s.get("user_id")]
        st["sessions"] += 1
        if s.get("status") == "completed":
            st["completed"] += 1
            if s.get("overall_score"):
                st["_scores"].append(s["overall_score"])
        c = s.get("created_at")
        if isinstance(c, datetime) and (st["last_active"] is None or c > st["last_active"]):
            st["last_active"] = c
    for st in out.values():
        sc = st.pop("_scores")
        st["best"] = round(max(sc), 1) if sc else 0.0
        st["avg"] = round(sum(sc) / len(sc), 1) if sc else 0.0
        st["last_active"] = _iso(st["last_active"])
    return out


# ── overview ──────────────────────────────────────────────────────────────────

@router.get("/overview")
async def overview(days: int = Query(30, ge=7, le=180), db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    users = await db.users.find({}, {"created_at": 1, "is_active": 1, "role": 1, "email": 1}).to_list(None)
    sessions = await db.sessions.find({}, SESSION_FIELDS).to_list(None)
    now = datetime.utcnow()
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    start = today - timedelta(days=days - 1)
    prev_start = start - timedelta(days=days)
    pm = _pass_mark()

    completed = [s for s in sessions if s.get("status") == "completed"]
    scored = [s for s in completed if s.get("overall_score")]

    def window(lo, hi):
        ss = [s for s in sessions if isinstance(s.get("created_at"), datetime) and lo <= s["created_at"] < hi]
        comp = [s for s in ss if s.get("status") == "completed" and s.get("overall_score")]
        return {
            "interviews": len(ss),
            "avg_score": round(sum(s["overall_score"] for s in comp) / len(comp), 1) if comp else 0.0,
            "pass_rate": round(100 * sum(1 for s in comp if s["overall_score"] >= pm) / len(comp), 1) if comp else 0.0,
            "new_users": sum(1 for u in users if isinstance(u.get("created_at"), datetime) and lo <= u["created_at"] < hi),
        }

    cur, prev = window(start, now + timedelta(seconds=1)), window(prev_start, start)
    active_ids = {s.get("user_id") for s in sessions if isinstance(s.get("created_at"), datetime) and s["created_at"] >= now - timedelta(days=7)}

    # interviews per day (started / completed / average score)
    per_day = []
    for i in range(days):
        d0 = start + timedelta(days=i); d1 = d0 + timedelta(days=1)
        ss = [s for s in sessions if isinstance(s.get("created_at"), datetime) and d0 <= s["created_at"] < d1]
        comp = [s for s in ss if s.get("status") == "completed" and s.get("overall_score")]
        per_day.append({
            "date": d0.strftime("%Y-%m-%d"),
            "started": len(ss),
            "completed": sum(1 for s in ss if s.get("status") == "completed"),
            "avg_score": round(sum(s["overall_score"] for s in comp) / len(comp), 1) if comp else None,
        })

    # where unfinished interviews stopped, and a funnel of rounds reached
    unfinished = [s for s in sessions if s.get("status") != "completed"]
    stops = Counter(_stopped_at(s) for s in unfinished)
    reached = {p: 0 for p in PHASES}
    for s in sessions:
        last = PHASES.index(_stopped_at(s)) if s.get("status") != "completed" else len(PHASES) - 1
        for p in PHASES[: last + 1]:
            reached[p] += 1
    funnel = [{"phase": p, "label": PHASE_LABEL[p], "reached": reached[p], "stopped_here": stops.get(p, 0)} for p in PHASES]
    funnel.append({"phase": "done", "label": "Finished", "reached": len(completed), "stopped_here": 0})

    # round averages and score distribution
    rounds = []
    for p in PHASES:
        vals = [s.get(PHASE_SCORE[p]) or 0 for s in completed]
        rounds.append({"phase": p, "label": PHASE_LABEL[p], "avg": round(sum(vals) / len(vals), 1) if vals else 0.0})
    buckets = [{"range": f"{b}-{b + 9 if b < 90 else 100}", "count": 0} for b in range(0, 100, 10)]
    for s in scored:
        buckets[min(9, int(s["overall_score"] // 10))]["count"] += 1

    weak = Counter(t for s in completed for t in (s.get("weak_topics") or []))
    roles = Counter((s.get("job_role") or "Unknown") for s in sessions)

    return {
        "window_days": days,
        "kpis": {
            "total_users": len(users),
            "active_users_7d": len(active_ids),
            "admins": sum(1 for u in users if user_role(u) == "admin"),
            "suspended": sum(1 for u in users if u.get("is_active") is False),
            "interviews_total": len(sessions),
            "interviews_today": sum(1 for s in sessions if isinstance(s.get("created_at"), datetime) and s["created_at"] >= today),
            "completed_total": len(completed),
            "completion_rate": round(100 * len(completed) / len(sessions), 1) if sessions else 0.0,
            "avg_score": round(sum(s["overall_score"] for s in scored) / len(scored), 1) if scored else 0.0,
            "pass_rate": round(100 * sum(1 for s in scored if s["overall_score"] >= pm) / len(scored), 1) if scored else 0.0,
            "pass_mark": pm,
        },
        "window": {"current": cur, "previous": prev},
        "per_day": per_day,
        "funnel": funnel,
        "rounds": rounds,
        "score_distribution": buckets,
        "weak_topics": [{"topic": t, "count": c} for t, c in weak.most_common(10)],
        "roles": [{"role": r, "count": c} for r, c in roles.most_common(8)],
    }


# ── users ─────────────────────────────────────────────────────────────────────

@router.get("/users")
async def list_users(
    q: str = "", role: str = "", status: str = "", sort: str = "last_active",
    db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin),
):
    users = await db.users.find({}, {"hashed_password": 0}).to_list(None)
    stats = await _session_stats_by_user(db)
    empty = {"sessions": 0, "completed": 0, "best": 0.0, "avg": 0.0, "last_active": None}
    rows = [_user_card(u, stats.get(u["_id"], dict(empty))) for u in users]
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in r["full_name"].lower() or ql in r["email"].lower()]
    if role in ("admin", "user"):
        rows = [r for r in rows if r["role"] == role]
    if status == "active":
        rows = [r for r in rows if r["is_active"]]
    elif status == "suspended":
        rows = [r for r in rows if not r["is_active"]]
    keys = {
        "last_active": lambda r: r["last_active"] or "",
        "best": lambda r: r["best"], "avg": lambda r: r["avg"],
        "sessions": lambda r: r["sessions"], "name": lambda r: r["full_name"].lower(),
        "joined": lambda r: r["created_at"] or "",
    }
    rows.sort(key=keys.get(sort, keys["last_active"]), reverse=sort != "name")
    return {"total": len(users), "shown": len(rows), "users": rows}


@router.get("/users/{user_id}")
async def user_detail(user_id: str, db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    u = await db.users.find_one({"_id": user_id}, {"hashed_password": 0})
    if not u:
        raise HTTPException(404, "User not found")
    sessions = await db.sessions.find({"user_id": user_id}, SESSION_FIELDS).sort("created_at", -1).to_list(100)
    stats = (await _session_stats_by_user(db)).get(user_id, {"sessions": 0, "completed": 0, "best": 0.0, "avg": 0.0, "last_active": None})
    weak = Counter(t for s in sessions for t in (s.get("weak_topics") or []))
    return {
        **_user_card(u, stats),
        "weak_topics": [{"topic": t, "count": c} for t, c in weak.most_common(6)],
        "sessions": [{
            "id": s["_id"], "job_role": s.get("job_role", ""), "status": s.get("status"),
            "created_at": _iso(s.get("created_at")), "completed_at": _iso(s.get("completed_at")),
            "overall": round(s.get("overall_score") or 0, 1),
            "rounds": {p: round(s.get(PHASE_SCORE[p]) or 0, 1) for p in PHASES},
            "stopped_at": None if s.get("status") == "completed" else PHASE_LABEL[_stopped_at(s)],
        } for s in sessions],
    }


class UserPatch(BaseModel):
    is_active: Optional[bool] = None
    role: Optional[str] = Field(default=None, pattern="^(admin|user)$")


@router.patch("/users/{user_id}")
async def update_user(user_id: str, patch: UserPatch, db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    u = await db.users.find_one({"_id": user_id})
    if not u:
        raise HTTPException(404, "User not found")
    if user_id == admin["_id"] and (patch.is_active is False or patch.role == "user"):
        raise HTTPException(400, "You can't suspend or demote your own account")
    update: Dict[str, Any] = {"updated_at": datetime.utcnow()}
    if patch.is_active is not None:
        update["is_active"] = patch.is_active
    if patch.role is not None:
        update["role"] = patch.role
    await db.users.update_one({"_id": user_id}, {"$set": update})
    u = await db.users.find_one({"_id": user_id}, {"hashed_password": 0})
    stats = (await _session_stats_by_user(db)).get(user_id, {"sessions": 0, "completed": 0, "best": 0.0, "avg": 0.0, "last_active": None})
    return _user_card(u, stats)


@router.post("/users/{user_id}/reset")
async def reset_user(user_id: str, body: Dict[str, Any] = Body(...), db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    """Delete a user's interview history (sessions, feedback, roadmaps). Needs their email as confirmation."""
    u = await db.users.find_one({"_id": user_id})
    if not u:
        raise HTTPException(404, "User not found")
    if (body.get("confirm_email") or "").strip().lower() != (u.get("email") or "").lower():
        raise HTTPException(400, "Type the user's email to confirm")
    s = await db.sessions.delete_many({"user_id": user_id})
    f = await db.feedbacks.delete_many({"user_id": user_id})
    r = await db.roadmaps.delete_many({"user_id": user_id})
    return {"deleted": {"sessions": s.deleted_count, "feedbacks": f.deleted_count, "roadmaps": r.deleted_count}}


# ── question bank ─────────────────────────────────────────────────────────────

class QuestionIn(BaseModel):
    question: str = Field(min_length=8)
    topic: str = Field(min_length=2)
    subtopic: Optional[str] = None
    difficulty: str = Field(pattern="^(easy|medium|hard)$")
    type: str = Field(pattern="^(aptitude_mcq|role_mcq|technical|coding)$")
    role_category: str = "general"
    options: List[str] = []
    correct_option: Optional[str] = None
    expected_keywords: List[str] = []
    ideal_answer: Optional[str] = None
    tags: List[str] = []


def _check_question(q: QuestionIn):
    if q.type in ("aptitude_mcq", "role_mcq"):
        if len([o for o in q.options if o.strip()]) < 2:
            raise HTTPException(400, "Multiple-choice questions need at least two options")
        if (q.correct_option or "").upper() not in [chr(65 + i) for i in range(len(q.options))]:
            raise HTTPException(400, "Pick which option is correct")


async def _question_usage(db) -> Dict[str, Dict[str, Any]]:
    sessions = await db.sessions.find({}, {"answers.question_id": 1, "answers.is_correct": 1, "answers.composite_score": 1, "answers.question_type": 1}).to_list(None)
    use: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"asked": 0, "correct": 0, "mcq": 0, "score_sum": 0.0})
    for s in sessions:
        for a in s.get("answers", []):
            qid = a.get("question_id")
            if not qid:
                continue
            u = use[qid]
            u["asked"] += 1
            if a.get("is_correct") is not None:
                u["mcq"] += 1
                u["correct"] += 1 if a.get("is_correct") else 0
            u["score_sum"] += float(a.get("composite_score") or 0)
    return use


def _difficulty_signal(q: Dict[str, Any], u: Dict[str, Any]) -> Dict[str, Any]:
    asked = u.get("asked", 0)
    if u.get("mcq"):
        rate = 100 * u["correct"] / u["mcq"]
    elif asked:
        rate = 10 * u["score_sum"] / asked  # composite is 0–10
    else:
        rate = None
    flag = None
    if rate is not None and asked >= 3:
        if rate >= 85:
            flag = "too_easy"
        elif rate <= 25:
            flag = "too_hard"
    return {"asked": asked, "success_rate": round(rate, 1) if rate is not None else None, "flag": flag}


@router.get("/questions")
async def list_questions(
    q: str = "", type: str = "", difficulty: str = "", topic: str = "", flag: str = "",
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100),
    db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin),
):
    docs = await db.questions.find({}).to_list(None)
    usage = await _question_usage(db)
    rows = []
    for d in docs:
        sig = _difficulty_signal(d, usage.get(d["_id"], {}))
        rows.append({
            "id": d["_id"], "question": d.get("question", ""), "topic": d.get("topic", ""), "subtopic": d.get("subtopic"),
            "difficulty": d.get("difficulty", "medium"), "type": d.get("type", ""), "role_category": d.get("role_category", "general"),
            "options": d.get("options", []), "correct_option": d.get("correct_option"),
            "expected_keywords": d.get("expected_keywords", []), "ideal_answer": d.get("ideal_answer"), "tags": d.get("tags", []),
            "custom": bool(d.get("created_by")), **sig,
        })
    facets = {
        "types": Counter(r["type"] for r in rows),
        "difficulties": Counter(r["difficulty"] for r in rows),
        "topics": [t for t, _ in Counter(r["topic"] for r in rows).most_common(40)],
        "flags": Counter(r["flag"] for r in rows if r["flag"]),
    }
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in r["question"].lower() or ql in r["topic"].lower() or any(ql in t.lower() for t in r["tags"])]
    if type:
        rows = [r for r in rows if r["type"] == type]
    if difficulty:
        rows = [r for r in rows if r["difficulty"] == difficulty]
    if topic:
        rows = [r for r in rows if r["topic"] == topic]
    if flag:
        rows = [r for r in rows if r["flag"] == flag]
    rows.sort(key=lambda r: (-r["asked"], r["topic"], r["question"]))
    total = len(rows)
    start = (page - 1) * page_size
    return {"total": total, "page": page, "page_size": page_size, "facets": facets, "questions": rows[start:start + page_size]}


@router.post("/questions", status_code=201)
async def create_question(body: QuestionIn, db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    _check_question(body)
    doc = body.model_dump()
    doc["_id"] = str(uuid.uuid4())
    doc["correct_option"] = (doc.get("correct_option") or "").upper() or None
    doc["requires_code"] = body.type == "coding"
    doc["created_by"] = admin["_id"]
    doc["created_at"] = datetime.utcnow()
    await db.questions.insert_one(doc)
    return {"id": doc["_id"]}


@router.put("/questions/{qid}")
async def update_question(qid: str, body: QuestionIn, db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    _check_question(body)
    existing = await db.questions.find_one({"_id": qid})
    if not existing:
        raise HTTPException(404, "Question not found")
    update = body.model_dump()
    update["correct_option"] = (update.get("correct_option") or "").upper() or None
    update["requires_code"] = body.type == "coding"
    update["updated_by"] = admin["_id"]
    update["updated_at"] = datetime.utcnow()
    await db.questions.update_one({"_id": qid}, {"$set": update})
    return {"id": qid}


@router.delete("/questions/{qid}")
async def delete_question(qid: str, db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    res = await db.questions.delete_one({"_id": qid})
    if not res.deleted_count:
        raise HTTPException(404, "Question not found")
    return {"deleted": qid}


# ── coding round monitor ──────────────────────────────────────────────────────

_PASSED = re.compile(r"Passed\s+(\d+)\s+of\s+(\d+)")


@router.get("/coding")
async def coding_monitor(db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    sessions = await db.sessions.find({}, {"answers": 1, "created_at": 1}).to_list(None)
    subs = []
    for s in sessions:
        prev_time = None
        for a in s.get("answers", []):
            t = a.get("answered_at")
            if a.get("question_type") == "coding" or a.get("phase") == "coding":
                r = _piston(a)
                m = _PASSED.search(r.get("stdout") or "")
                gap = (t - prev_time).total_seconds() if isinstance(t, datetime) and isinstance(prev_time, datetime) else None
                subs.append({
                    "question_id": a.get("question_id"), "question": a.get("question_text", ""),
                    "language": a.get("code_language") or "unknown",
                    "score": float(a.get("coding_score") or 0),
                    "verdict": r.get("verdict") or r.get("status") or ("Accepted" if m and m.group(1) == m.group(2) else "Unknown"),
                    "passed": int(m.group(1)) if m else None, "tests": int(m.group(2)) if m else None,
                    "stderr": (r.get("stderr") or "").strip(),
                    "stdout": (r.get("stdout") or "").strip(),
                    "seconds": gap if gap is not None and 0 < gap < 3 * 3600 else None,
                    "at": _iso(t),
                })
            if isinstance(t, datetime):
                prev_time = t
    total = len(subs)

    # coding_score is out of 10, so "accepted" comes from the run itself: the verdict, or every test passing
    def _ok(x):
        return x["verdict"] == "Accepted" or (x["tests"] is not None and x["tests"] > 0 and x["passed"] == x["tests"])

    accepted = sum(1 for x in subs if _ok(x))
    verdicts = Counter(x["verdict"] for x in subs)
    langs = Counter(x["language"] for x in subs)

    # most common error lines
    errs = Counter()
    for x in subs:
        if _ok(x):
            continue
        text = x["stderr"] or x["stdout"]
        line = next((l.strip() for l in text.splitlines() if re.search(r"error|not found|exception|wrong|expected|timed? ?out", l, re.I)), "")
        if line:
            errs[re.sub(r"\d+", "#", line)[:140]] += 1

    per_q: Dict[str, Dict[str, Any]] = {}
    for x in subs:
        k = x["question_id"] or x["question"][:60]
        p = per_q.setdefault(k, {"question": x["question"], "attempts": 0, "accepted": 0, "score_sum": 0.0, "secs": []})
        p["attempts"] += 1
        p["accepted"] += 1 if _ok(x) else 0
        p["score_sum"] += x["score"]
        if x["seconds"]:
            p["secs"].append(x["seconds"])
    questions = sorted([{
        "question": p["question"], "attempts": p["attempts"],
        "accept_rate": round(100 * p["accepted"] / p["attempts"], 1),
        "avg_score": round(p["score_sum"] / p["attempts"], 1),
        "avg_minutes": round(sum(p["secs"]) / len(p["secs"]) / 60, 1) if p["secs"] else None,
    } for p in per_q.values()], key=lambda r: -r["attempts"])

    return {
        "total": total,
        "accept_rate": round(100 * accepted / total, 1) if total else 0.0,
        "avg_score": round(sum(x["score"] for x in subs) / total, 1) if total else 0.0,
        "verdicts": [{"verdict": v, "count": c} for v, c in verdicts.most_common()],
        "languages": [{"language": l, "count": c} for l, c in langs.most_common()],
        "common_errors": [{"error": e, "count": c} for e, c in errs.most_common(8)],
        "questions": questions,
        "recent": sorted(subs, key=lambda x: x["at"] or "", reverse=True)[:12],
    }


# ── AI health ─────────────────────────────────────────────────────────────────

@router.get("/ai-health")
async def ai_health(admin=Depends(require_admin)):
    return {"model": settings.GEMINI_MODEL, **ai_metrics.snapshot(configured=bool(settings.GEMINI_API_KEY))}


# ── leaderboard ───────────────────────────────────────────────────────────────

@router.get("/leaderboard")
async def leaderboard(
    role: str = "", days: int = Query(0, ge=0, le=365), limit: int = Query(25, ge=5, le=200),
    db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin),
):
    filt: Dict[str, Any] = {"status": "completed"}
    sessions = await db.sessions.find(filt, {k: 1 for k in ("user_id", "job_role", "overall_score", "created_at", "aptitude_score", "role_mcq_score", "adaptive_score", "coding_score")}).to_list(None)
    if days:
        cut = datetime.utcnow() - timedelta(days=days)
        sessions = [s for s in sessions if isinstance(s.get("created_at"), datetime) and s["created_at"] >= cut]
    if role:
        sessions = [s for s in sessions if (s.get("job_role") or "").lower() == role.lower()]
    users = {u["_id"]: u for u in await db.users.find({}, {"full_name": 1, "email": 1}).to_list(None)}
    best: Dict[str, Dict[str, Any]] = {}
    count = Counter()
    for s in sessions:
        uid = s.get("user_id")
        count[uid] += 1
        if uid not in best or (s.get("overall_score") or 0) > (best[uid].get("overall_score") or 0):
            best[uid] = s
    rows = []
    for uid, s in best.items():
        u = users.get(uid, {})
        rows.append({
            "user_id": uid, "name": u.get("full_name", "Deleted user"), "email": u.get("email", ""),
            "best": round(s.get("overall_score") or 0, 1), "role": s.get("job_role", ""),
            "interviews": count[uid], "date": _iso(s.get("created_at")),
            "rounds": {PHASE_LABEL[p]: round(s.get(PHASE_SCORE[p]) or 0, 1) for p in PHASES},
        })
    rows.sort(key=lambda r: -r["best"])
    for i, r in enumerate(rows):
        r["rank"] = i + 1
    roles = sorted({s.get("job_role") for s in await db.sessions.find({"status": "completed"}, {"job_role": 1}).to_list(None) if s.get("job_role")})
    return {"rows": rows[:limit], "roles": roles, "pass_mark": _pass_mark()}


# ── settings ──────────────────────────────────────────────────────────────────

@router.get("/settings")
async def get_settings(db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    doc = await db.app_settings.find_one({"_id": app_settings.DOC_ID}) or {}
    return {
        "settings": app_settings.runtime, "defaults": app_settings.DEFAULTS,
        "updated_at": _iso(doc.get("updated_at")), "updated_by": doc.get("updated_by"),
        "admin_emails_from_env": [e.strip() for e in (settings.ADMIN_EMAILS or "").split(",") if e.strip()],
    }


@router.put("/settings")
async def put_settings(patch: Dict[str, Any] = Body(...), db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    try:
        s = await app_settings.save(db, patch, admin.get("email", admin["_id"]))
    except (ValueError, TypeError) as e:
        raise HTTPException(400, str(e))
    return {"settings": s}


@router.post("/settings/reset")
async def reset_settings(db: AsyncIOMotorDatabase = Depends(get_mongo_db), admin=Depends(require_admin)):
    return {"settings": await app_settings.reset(db, admin.get("email", admin["_id"]))}
