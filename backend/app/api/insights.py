"""
User dashboard insights: everything the candidate's dashboard shows, computed
from their own sessions in one request.
"""

from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any, Dict, List

from fastapi import APIRouter, Depends
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.api.auth import get_current_user
from app.database import get_mongo_db
from app.services import app_settings

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])

ROUNDS = [
    ("aptitude_mcq", "Aptitude", "aptitude_score"),
    ("role_mcq", "Role knowledge", "role_mcq_score"),
    ("adaptive", "Follow-ups", "adaptive_score"),
    ("coding", "Coding", "coding_score"),
    ("communication", "Communication", "communication_score"),
    ("confidence", "Confidence", "confidence_indicator"),
]


def _iso(d):
    return d.isoformat() + "Z" if isinstance(d, datetime) else None


def _r(v):
    return round(float(v or 0), 1)


def _streak(days: List[datetime.date]) -> Dict[str, int]:
    if not days:
        return {"current": 0, "best": 0}
    ds = sorted(set(days))
    best = run = 1
    for a, b in zip(ds, ds[1:]):
        run = run + 1 if (b - a).days == 1 else 1
        best = max(best, run)
    today = datetime.utcnow().date()
    cur = 0
    d = today if today in ds else today - timedelta(days=1)
    s = set(ds)
    while d in s:
        cur += 1
        d -= timedelta(days=1)
    return {"current": cur, "best": best}


@router.get("/insights")
async def insights(db: AsyncIOMotorDatabase = Depends(get_mongo_db), current_user=Depends(get_current_user)):
    sessions = await db.sessions.find({"user_id": current_user["_id"]}).sort("created_at", 1).to_list(200)
    completed = [s for s in sessions if s.get("status") == "completed"]
    pass_mark = float(app_settings.runtime.get("pass_mark", 60.0))

    # readiness: recent results count most (weights 3, 2, 1)
    recent = [s.get("overall_score") or 0 for s in completed[-3:]][::-1]
    weights = [3, 2, 1][: len(recent)]
    readiness = round(sum(v * w for v, w in zip(recent, weights)) / sum(weights), 1) if recent else 0.0
    prev_recent = [s.get("overall_score") or 0 for s in completed[-4:-1]][::-1]
    prev_ready = round(sum(v * w for v, w in zip(prev_recent, [3, 2, 1])) / sum([3, 2, 1][: len(prev_recent)]), 1) if prev_recent else None

    # per round: last score, change from the one before, history for sparklines
    rounds = []
    for key, label, field in ROUNDS:
        vals = [_r(s.get(field)) for s in completed]
        last = vals[-1] if vals else None
        prev = vals[-2] if len(vals) > 1 else None
        rounds.append({
            "key": key, "label": label, "last": last,
            "delta": round(last - prev, 1) if last is not None and prev is not None else None,
            "best": max(vals) if vals else None,
            "history": vals[-10:],
        })

    # timeline of completed interviews
    timeline = [{
        "id": s["_id"], "date": _iso(s.get("completed_at") or s.get("created_at")),
        "role": s.get("job_role", ""), "overall": _r(s.get("overall_score")),
        **{key: _r(s.get(field)) for key, _, field in ROUNDS},
    } for s in completed]

    # skill radar from the latest completed interview, with the average for comparison
    def radar_of(s):
        return {
            "Keywords": _r(s.get("keyword_coverage_score")),
            "Voice": _r(s.get("confidence_indicator")),
            "Coding": _r(s.get("coding_score")),
            "Communication": _r(s.get("communication_score")),
            "Depth": _r(s.get("adaptive_score")),
            "Aptitude": _r(s.get("aptitude_score")),
        }
    radar = []
    if completed:
        latest = radar_of(completed[-1])
        avg = defaultdict(float)
        for s in completed:
            for k, v in radar_of(s).items():
                avg[k] += v / len(completed)
        radar = [{"skill": k, "latest": latest[k], "average": round(avg[k], 1)} for k in latest]

    # voice: averages of the prosody the voice analyser stored, if any
    voice_rows = [p for s in sessions for p in (s.get("prosodic_scores") or []) if isinstance(p, dict)]
    def vavg(*keys):
        vals = [float(p[k]) for p in voice_rows for k in keys if isinstance(p.get(k), (int, float))]
        return round(sum(vals) / len(vals), 1) if vals else None
    voice = {
        "samples": len(voice_rows),
        "confidence": vavg("confidence", "confidence_score"),
        "pace_wpm": vavg("speech_rate_wpm", "wpm", "speaking_rate"),
        "fillers": vavg("filler_count", "fillers"),
        "pitch_variation": vavg("pitch_variation", "pitch_std"),
        "pauses": vavg("pause_ratio", "pauses"),
        "latest_confidence": _r(completed[-1].get("confidence_indicator")) if completed else None,
    }

    # weak topics: how often each came up weak, its latest score, and what was missed
    topics: Dict[str, Dict[str, Any]] = {}
    for s in completed:
        ts = s.get("topic_scores") or {}
        for t, sc in ts.items():
            e = topics.setdefault(t, {"topic": t, "scores": [], "weak_count": 0, "missed": defaultdict(int), "questions": []})
            e["scores"].append(_r(sc))
        for t in s.get("weak_topics") or []:
            topics.setdefault(t, {"topic": t, "scores": [], "weak_count": 0, "missed": defaultdict(int), "questions": []})["weak_count"] += 1
        for a in s.get("answers", []):
            t = a.get("topic")
            if t in topics and (a.get("is_correct") is False or (a.get("is_correct") is None and float(a.get("composite_score") or 0) < 5)):
                for kw in a.get("missed_keywords") or []:
                    topics[t]["missed"][kw] += 1
                if len(topics[t]["questions"]) < 3:
                    topics[t]["questions"].append(a.get("question_text", "")[:160])
    weak = []
    for t in topics.values():
        if not t["weak_count"]:
            continue
        sc = t["scores"]
        weak.append({
            "topic": t["topic"], "weak_count": t["weak_count"],
            "latest": sc[-1] if sc else None, "first": sc[0] if sc else None,
            "trend": round(sc[-1] - sc[0], 1) if len(sc) > 1 else None,
            "missed_keywords": [k for k, _ in sorted(t["missed"].items(), key=lambda kv: -kv[1])[:6]],
            "sample_questions": t["questions"],
        })
    weak.sort(key=lambda w: (w["latest"] if w["latest"] is not None else 0, -w["weak_count"]))

    # streak and goals
    days = [s["created_at"].date() for s in sessions if isinstance(s.get("created_at"), datetime)]
    streak = _streak(days)
    week_start = datetime.utcnow().date() - timedelta(days=datetime.utcnow().weekday())
    this_week = sum(1 for d in days if d >= week_start)
    best = max([s.get("overall_score") or 0 for s in completed], default=0)
    next_target = next((t for t in (50, 60, 70, 80, 90, 100) if t > readiness), 100)
    activity = []
    for i in range(83, -1, -1):  # 12 weeks of activity, oldest first
        d = datetime.utcnow().date() - timedelta(days=i)
        activity.append({"date": d.isoformat(), "count": sum(1 for x in days if x == d)})

    history = [{
        "id": s["_id"], "role": s.get("job_role", ""), "status": s.get("status"),
        "created_at": _iso(s.get("created_at")), "completed_at": _iso(s.get("completed_at")),
        "overall": _r(s.get("overall_score")), "answered": len(s.get("answers", [])),
        "weak_topics": s.get("weak_topics", [])[:4],
        "passed": (s.get("overall_score") or 0) >= pass_mark if s.get("status") == "completed" else None,
    } for s in reversed(sessions)]

    return {
        "user": {"name": current_user.get("full_name", ""), "email": current_user.get("email", ""), "joined": _iso(current_user.get("created_at"))},
        "pass_mark": pass_mark,
        "readiness": {"score": readiness, "previous": prev_ready, "based_on": len(recent), "target": next_target},
        "totals": {
            "interviews": len(sessions), "completed": len(completed), "in_progress": len(sessions) - len(completed),
            "best": _r(best), "average": _r(sum(s.get("overall_score") or 0 for s in completed) / len(completed)) if completed else 0.0,
        },
        "rounds": rounds,
        "timeline": timeline,
        "radar": radar,
        "voice": voice,
        "weak_topics": weak[:8],
        "streak": {**streak, "this_week": this_week, "weekly_goal": 3},
        "activity": activity,
        "history": history,
    }
