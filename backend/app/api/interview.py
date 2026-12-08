"""
Interview API Routes — Fixed 4-Phase Pattern

Phase 1: 15 General Aptitude MCQs  (same for all roles)  [NAVIGABLE]
Phase 2: 15 Role-based MCQs        (role-specific)        [NAVIGABLE]
Phase 3: 5  Adaptive open-ended Qs (role-based, difficulty adapts) [SEQUENTIAL]
Phase 4: 2  Coding questions       (write & execute code via Piston) [NAVIGABLE]

Total: 37 questions

Navigation model:
- Phase 1, 2, 4: All questions pre-loaded upfront; user can jump to any question freely
- Phase 3: Sequential only (adaptive difficulty depends on prior answers)
- Batch submission: Phase 1+2 answers collected locally then submitted when entering adaptive
                    Coding answers submitted individually (real-time execution)
"""

import re
import math
import uuid
import json
import random
import logging
from datetime import datetime
from typing import Optional, Dict, Any, List

import asyncio
from fastapi import APIRouter, Depends, HTTPException, File, Form, UploadFile
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.database import get_mongo_db, get_redis
from app.api.auth import get_current_user
from app.services.nlp_evaluator import nlp_evaluator
from app.services.scoring_engine import scoring_engine
from app.services.piston_service import piston_service
from app.services.gemini_service import gemini_service
from app.services.voice_analyzer import analyze_audio
from app.schemas import (
    StartInterviewRequest, StartInterviewResponse,
    SubmitAnswerRequest, SubmitAnswerResponse,
    QuestionResponse,
    BatchAnswerRequest, BatchAnswerResponse, SingleAnswerPayload,
    SectionTimeoutRequest,
)
from app.config import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/interview", tags=["interview"])

# ── Constants ──────────────────────────────────────────────────────────────────

# Feature toggle for the coding round (2 auto-graded Python questions)
ENABLE_CODING_PHASE = True

PHASE_ORDER  = ["aptitude_mcq", "role_mcq", "adaptive"] + (["coding"] if ENABLE_CODING_PHASE else [])
PHASE_SIZES  = {"aptitude_mcq": 15, "role_mcq": 15, "adaptive": 5, "coding": 2}
PHASE_LABELS = {
    "aptitude_mcq": "General Aptitude",
    "role_mcq":     "Role Knowledge",
    "adaptive":     "Technical Deep-Dive",
    "coding":       "Coding Challenge",
}
TOTAL_QUESTIONS = 35 if not ENABLE_CODING_PHASE else 37

# Navigable phases — questions delivered upfront; answers collected locally then batch-submitted
NAVIGABLE_PHASES = {"aptitude_mcq", "role_mcq"} | ({"coding"} if ENABLE_CODING_PHASE else set())

# ── Section timers ─────────────────────────────────────────────────────────────
# Minutes allowed per question, by question style and difficulty.
# A section's time limit is the sum over its questions, rounded up to a whole minute.
MINUTES_PER_QUESTION = {
    "mcq":    {"easy": 0.75, "medium": 1.0,  "hard": 1.5},
    "open":   {"easy": 2.0,  "medium": 3.0,  "hard": 4.0},
    "coding": {"easy": 10.0, "medium": 15.0, "hard": 25.0},
}
PHASE_STYLE = {"aptitude_mcq": "mcq", "role_mcq": "mcq", "adaptive": "open", "coding": "coding"}


def _question_minutes(phase: str, difficulty: str) -> float:
    table = MINUTES_PER_QUESTION[PHASE_STYLE[phase]]
    return table.get((difficulty or "medium").lower(), table["medium"])


async def _compute_section_time_limits(db, selected: Dict[str, List[str]]) -> Dict[str, int]:
    """
    Time limit (in seconds) for each section, from its questions' count and difficulty.
    The adaptive section's difficulty changes as the candidate answers, so it is
    budgeted at medium difficulty for every question.
    """
    limits: Dict[str, int] = {}
    for phase in PHASE_ORDER:
        ids = selected.get(phase, [])
        if not ids:
            continue
        if phase == "adaptive":
            minutes = PHASE_SIZES["adaptive"] * _question_minutes("adaptive", "medium")
        else:
            docs = await db.questions.find({"_id": {"$in": ids}}, {"difficulty": 1}).to_list(len(ids))
            minutes = sum(_question_minutes(phase, d.get("difficulty")) for d in docs)
        limits[phase] = int(math.ceil(minutes)) * 60
    return limits

# Map job roles to question category stored in DB
ROLE_CATEGORY_MAP = {
    "software engineer":      "software_engineering",
    "backend developer":      "software_engineering",
    "full stack developer":   "software_engineering",
    "system design engineer": "software_engineering",
    "cloud engineer":         "devops",
    "frontend developer":     "frontend",
    "data scientist":         "data_science",
    "ml engineer":            "data_science",
    "machine learning engineer": "data_science",
    "data engineer":          "data_science",
    "devops engineer":        "devops",
}


def _role_to_category(job_role: str) -> str:
    return ROLE_CATEGORY_MAP.get(job_role.lower().strip(), "software_engineering")


# ── Redis helpers ──────────────────────────────────────────────────────────────

async def _save_state(redis, session_id: str, state: Dict) -> None:
    raw = json.dumps(state)
    await redis.setex(f"session:{session_id}", settings.REDIS_SESSION_TTL, raw)
    # Mirror the state into the session document. Redis may be the in-memory
    # fallback, which a backend restart wipes; the session document survives it.
    try:
        db = await get_mongo_db()
        await db.sessions.update_one({"_id": session_id}, {"$set": {"live_state": raw}})
    except Exception as e:
        logger.warning("Could not mirror state for session %s: %s", session_id, e)


async def _load_state(redis, session_id: str) -> Optional[Dict]:
    raw = await redis.get(f"session:{session_id}")
    if raw:
        return json.loads(raw)
    # Redis lost it (e.g. backend restart): restore from the session document.
    try:
        db = await get_mongo_db()
        session = await db.sessions.find_one({"_id": session_id}, {"live_state": 1, "status": 1})
    except Exception as e:
        logger.warning("Could not read mirrored state for session %s: %s", session_id, e)
        return None
    if not session or not session.get("live_state") or session.get("status") != "active":
        return None
    raw = session["live_state"]
    await redis.setex(f"session:{session_id}", settings.REDIS_SESSION_TTL, raw)
    logger.info("Restored state for session %s from the session document", session_id)
    return json.loads(raw)


async def _question_doc(db, state: Optional[Dict], q_id: str) -> Optional[Dict]:
    """
    Look up a question by id. Gemini-written deep-dive questions live only in the
    session state (never in the shared question bank), so check there first.
    """
    if state:
        generated = (state.get("generated_questions") or {}).get(q_id)
        if generated:
            return generated
    return await db.questions.find_one({"_id": q_id})


# ── Gemini deep-dive questions (adaptive phase only) ────────────────────────────

ADAPTIVE_GENERATION_TIMEOUT = 20.0   # seconds; falls back to the question bank after this


async def _generate_next_adaptive_question(state: Dict) -> None:
    """
    After a deep-dive answer, ask Gemini to write the next deep-dive question from
    the candidate's answers so far, and put it in the next adaptive slot.
    If Gemini fails, the slot keeps the question pre-picked from the bank.
    Only ever touches the adaptive phase.
    """
    ids = state["questions"].get("adaptive", [])
    next_index = state["phase_index"] + 1
    if next_index >= len(ids):
        return
    role_category = state.get("role_category", "software_engineering")
    topics = ROLE_CATEGORY_TOPICS.get(role_category, ROLE_CATEGORY_TOPICS["software_engineering"])
    generated = await gemini_service.generate_adaptive_question(
        job_role=state.get("job_role", "Software Engineer"),
        topics=topics,
        difficulty=state.get("adaptive_difficulty", "medium"),
        history=state.get("adaptive_history", []),
        timeout=ADAPTIVE_GENERATION_TIMEOUT,
    )
    if not generated:
        logger.info("Deep-dive Q%d: using the question bank (Gemini unavailable)", next_index + 1)
        return
    q_id = f"gen-{uuid.uuid4()}"
    doc = {
        "_id": q_id,
        "type": "technical",
        "requires_code": False,
        "generated": True,
        "role_category": role_category,
        **generated,
    }
    state.setdefault("generated_questions", {})[q_id] = doc
    ids[next_index] = q_id
    logger.info("Deep-dive Q%d: generated by Gemini (%s, %s)", next_index + 1, doc["topic"], doc["difficulty"])


# ── Question builder helper ────────────────────────────────────────────────────

def _build_q_response(
    q: Dict,
    phase: str,
    q_in_phase: int,
    total_in_phase: int,
    overall_progress: int,
) -> QuestionResponse:
    return QuestionResponse(
        id=q["_id"],
        question=_display_question_text(q),
        topic=q.get("topic", "General"),
        subtopic=q.get("subtopic"),
        difficulty=q.get("difficulty", "medium"),
        type=q.get("type", phase),
        expected_keywords=q.get("expected_keywords", []),
        requires_code=q.get("requires_code", False),
        language_hint=q.get("language_hint"),
        options=q.get("options", []),        # MCQ options included; correct_option NEVER sent
        phase=phase,
        phase_label=PHASE_LABELS.get(phase, phase),
        q_in_phase=q_in_phase,
        total_in_phase=total_in_phase,
        overall_progress=overall_progress,
        # Hidden test cases never leave the server
        test_cases=[tc for tc in q.get("test_cases", []) if not tc.get("hidden")],
        starter_code=q.get("starter_code"),
        method_name=q.get("method_name"),
    )


ROLE_CATEGORY_TOPICS = {
    "software_engineering": ["OS", "OOP", "DBMS", "Computer Networks", "Java", "Python", "Web Development", "DSA", "FastAPI"],
    "devops": ["OS", "Computer Networks", "DBMS", "Python", "Web Development"],
    "frontend": ["Web Development", "DSA", "OOP"],
    "data_science": ["Machine Learning", "Python", "DBMS", "DSA", "MongoDB"],
}

# ── Pre-select all questions for a session ─────────────────────────────────────

def _display_question_text(q: Dict) -> str:
    """Question text as shown to the candidate: coding questions lose their "(Company Interview)" tag."""
    text = q.get("question", "") or ""
    if q.get("type") == "coding":
        text = re.sub(r"^\(.*?\)\s*", "", text)
    return text


def _normalize_question_text(text: str) -> str:
    """Question text without a "(Company Interview)" prefix, case and spacing, for duplicate checks."""
    text = re.sub(r"^\(.*?\)\s*", "", text or "")
    return re.sub(r"\s+", " ", text).strip().lower()


async def _seen_question_texts(db, user_id: Optional[str]) -> set:
    """Normalized texts of every question this user was asked in earlier interviews."""
    if not user_id:
        return set()
    seen = set()
    cursor = db.sessions.find({"user_id": user_id}, {"answers.question_text": 1})
    async for sess in cursor:
        for ans in sess.get("answers", []):
            if ans.get("question_text"):
                seen.add(_normalize_question_text(ans["question_text"]))
    return seen


async def _preselect_questions(db, role_category: str, user_id: Optional[str] = None) -> Dict[str, List[str]]:
    """
    Randomly pick question IDs for all phases up front.
    - No question appears twice in one interview, even when the bank holds
      several copies of it (e.g. the same problem under different company tags).
    - Questions the user saw in earlier interviews are used only when there
      aren't enough new ones.
    Returns dict: {phase_name: [id, ...]}
    """
    seen_before = await _seen_question_texts(db, user_id)
    used_in_session: set = set()

    async def pick(query: Dict, count: int) -> List[str]:
        docs = await db.questions.find(query, {"_id": 1, "question": 1}).to_list(None)
        random.shuffle(docs)
        fresh, repeats = [], []
        texts_here = set()
        for d in docs:
            key = _normalize_question_text(d.get("question", ""))
            if key in used_in_session or key in texts_here:
                continue
            texts_here.add(key)
            (repeats if key in seen_before else fresh).append(d)
        chosen = (fresh + repeats)[:count]
        for d in chosen:
            used_in_session.add(_normalize_question_text(d.get("question", "")))
        return [d["_id"] for d in chosen]

    aptitude_ids = await pick({"type": "aptitude_mcq"}, 15)
    role_mcq_ids = await pick({"type": "role_mcq", "role_category": role_category}, 15)
    # Fallback: if role doesn't have enough MCQs, pull from software_engineering
    if len(role_mcq_ids) < 15:
        extra = await pick({"type": "role_mcq", "role_category": "software_engineering"}, 15 - len(role_mcq_ids))
        role_mcq_ids += extra

    topics = ROLE_CATEGORY_TOPICS.get(role_category, ROLE_CATEGORY_TOPICS["software_engineering"])
    adaptive_ids = await pick({"type": "technical", "topic": {"$in": topics}}, 5)
    # Fallback for adaptive if not enough questions match the topic
    if len(adaptive_ids) < 5:
        extra = await pick({"type": "technical"}, 5 - len(adaptive_ids))
        adaptive_ids += extra

    if ENABLE_CODING_PHASE:
        coding_ids = await _pick_coding_questions(pick, role_category)
    else:
        coding_ids = []

    return {
        "aptitude_mcq": aptitude_ids[:15],
        "role_mcq":     role_mcq_ids[:15],
        "adaptive":     adaptive_ids[:5],
        "coding":       coding_ids[:2] if ENABLE_CODING_PHASE else [],
    }


async def _pick_coding_questions(pick, role_category: str) -> List[str]:
    """
    Pick 2 auto-gradable coding questions: one easy, then one medium or hard.
    Falls back to the software engineering pool, then to any difficulty,
    when the role doesn't have enough gradable questions.
    """
    chosen: List[str] = []
    categories = [role_category] + (["software_engineering"] if role_category != "software_engineering" else [])
    wanted = [{"difficulty": "easy"}, {"difficulty": {"$in": ["medium", "hard"]}}]
    for diff_query in wanted:
        for cat in categories:
            ids = await pick({"type": "coding", "auto_gradable": True, "role_category": cat, **diff_query}, 1)
            if ids:
                chosen.append(ids[0])
                break
    for cat in categories:
        if len(chosen) >= 2:
            break
        chosen += await pick({"type": "coding", "auto_gradable": True, "role_category": cat}, 2 - len(chosen))
    return chosen[:2]


# ── Fetch all question docs for navigable phases ──────────────────────────────

async def _fetch_navigable_questions(db, selected: Dict[str, List[str]]) -> List[QuestionResponse]:
    """
    Fetch full question documents for all navigable phases (Phase 1, 2, and Coding if enabled)
    so they can be sent to the frontend at session start.
    Returns questions ordered: aptitude_mcqs (1-15), role_mcqs (1-15), [coding (1-2)].
    """
    all_qs: List[QuestionResponse] = []
    phases = ["aptitude_mcq", "role_mcq"] + (["coding"] if ENABLE_CODING_PHASE else [])

    for phase in phases:
        ids = selected.get(phase, [])
        total_in = PHASE_SIZES[phase]
        for idx, q_id in enumerate(ids):
            q_doc = await db.questions.find_one({"_id": q_id})
            if q_doc:
                all_qs.append(_build_q_response(q_doc, phase, idx + 1, total_in, 0))

    return all_qs


# ── Start Interview ────────────────────────────────────────────────────────────

@router.post("/start", response_model=StartInterviewResponse)
async def start_interview(
    data: StartInterviewRequest,
    db:   AsyncIOMotorDatabase = Depends(get_mongo_db),
    redis=Depends(get_redis),
    current_user=Depends(get_current_user),
):
    resume = await db.resumes.find_one({"_id": data.resume_id, "user_id": current_user["_id"]})
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")

    role_category = _role_to_category(data.job_role)

    # Pre-select all question IDs
    selected = await _preselect_questions(db, role_category, current_user["_id"])
    if not selected["aptitude_mcq"]:
        raise HTTPException(status_code=422, detail="Question bank not seeded. Run seed_database.py first.")

    # Create MongoDB session document
    session_id = str(uuid.uuid4())
    session_doc = {
        "_id":            session_id,
        "user_id":        current_user["_id"],
        "resume_id":      data.resume_id,
        "job_role":       data.job_role,
        "role_category":  role_category,
        "status":         "active",
        "answers":        [],
        "overall_score":  0.0,
        "aptitude_score": 0.0, "aptitude_correct": 0,
        "role_mcq_score": 0.0, "role_mcq_correct": 0,
        "adaptive_score": 0.0,
        "coding_score":   0.0,
        "technical_score": 0.0,
        "topic_scores":   {}, "topic_statuses": {},
        "weak_topics":    [], "strong_topics": [],
        "created_at":     datetime.utcnow(),
        "completed_at":   None,
    }
    await db.sessions.insert_one(session_doc)

    # Store state in Redis
    state = {
        "session_id":    session_id,
        "job_role":      data.job_role,
        "role_category": role_category,
        "phase":         "aptitude_mcq",
        "phase_index":   0,
        "questions":     selected,    # {phase: [id, ...]}
        "adaptive_difficulty":      "easy",
        "adaptive_rolling_scores":  [],
        "questions_answered":       0,
        "submitted_phases":         [],
    }
    section_time_limits = await _compute_section_time_limits(db, selected)
    state["section_time_limits"] = section_time_limits
    await _save_state(redis, session_id, state)
    await db.sessions.update_one(
        {"_id": session_id}, {"$set": {"section_time_limits": section_time_limits}}
    )

    # Fetch all navigable questions upfront (Phase 1 + Phase 2 + Coding)
    all_navigable = await _fetch_navigable_questions(db, selected)
    if not all_navigable:
        raise HTTPException(status_code=500, detail="Failed to load questions")

    return StartInterviewResponse(
        session_id=session_id,
        first_question=all_navigable[0],
        total_questions=TOTAL_QUESTIONS,
        message="Interview started! Navigate freely through MCQs and Coding questions.",
        all_navigable_questions=all_navigable,
        section_time_limits=section_time_limits,
    )


# ── Batch Answer Submission (Phase 1, 2, Coding) ──────────────────────────────

@router.post("/batch-answers", response_model=BatchAnswerResponse)
async def submit_batch_answers(
    data: BatchAnswerRequest,
    db:   AsyncIOMotorDatabase = Depends(get_mongo_db),
    redis=Depends(get_redis),
    current_user=Depends(get_current_user),
):
    """
    Accept all answers for a navigable phase in one shot.
    Called when the user clicks 'Finish MCQs & Continue' or submits coding answers.
    Idempotent per phase — re-submitting replaces previous answers for that phase.
    """
    session = await db.sessions.find_one({"_id": data.session_id, "user_id": current_user["_id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session["status"] != "active":
        return BatchAnswerResponse(
            phase=data.phase,
            submitted=0,
            next_phase="complete",
            next_phase_label="Complete",
            first_adaptive_question=None,
            session_complete=True,
            message="Session already completed",
        )

    state = await _load_state(redis, data.session_id)
    if not state:
        raise HTTPException(status_code=400, detail="Session state expired. Please start a new interview.")

    if data.phase not in NAVIGABLE_PHASES:
        raise HTTPException(status_code=400, detail=f"Phase '{data.phase}' is not a navigable phase.")

    # Score all submitted answers
    answer_records = []
    for ans in data.answers:
        q_doc = await db.questions.find_one({"_id": ans.question_id})
        if not q_doc:
            continue
        if data.phase in ("aptitude_mcq", "role_mcq"):
            record, _ = await _score_mcq_single(ans, q_doc, data.phase)
        else:  # coding
            record, _ = await _score_coding_single(ans, q_doc)
        answer_records.append(record)

    # Replace previous answers for this phase (allows answer changes before submission)
    await db.sessions.update_one(
        {"_id": data.session_id},
        {"$pull": {"answers": {"phase": data.phase}}},
    )
    if answer_records:
        await db.sessions.update_one(
            {"_id": data.session_id},
            {"$push": {"answers": {"$each": answer_records}}},
        )

    # Track submitted phases
    if data.phase not in state.get("submitted_phases", []):
        state.setdefault("submitted_phases", []).append(data.phase)

    # Determine what comes next
    next_phase = _next_server_phase(data.phase, state)
    next_phase_label = PHASE_LABELS.get(next_phase, next_phase)
    session_complete = False
    first_adaptive_q = None

    if next_phase == "adaptive":
        state["phase"] = "adaptive"
        state["phase_index"] = 0
        adaptive_ids = state["questions"].get("adaptive", [])
        if adaptive_ids:
            q_doc = await db.questions.find_one({"_id": adaptive_ids[0]})
            if q_doc:
                first_adaptive_q = _build_q_response(q_doc, "adaptive", 1, 5, 0)
        # Count MCQ answers as answered
        state["questions_answered"] = (
            len(state["questions"].get("aptitude_mcq", [])) +
            len(state["questions"].get("role_mcq", []))
        )
    elif next_phase == "coding":
        state["phase"] = "coding"
        state["phase_index"] = 0
    elif next_phase == "complete":
        session_complete = True
        await db.sessions.update_one(
            {"_id": data.session_id},
            {"$set": {"status": "completed", "completed_at": datetime.utcnow()}},
        )

    await _save_state(redis, data.session_id, state)

    return BatchAnswerResponse(
        phase=data.phase,
        submitted=len(answer_records),
        next_phase=next_phase,
        next_phase_label=next_phase_label,
        first_adaptive_question=first_adaptive_q,
        session_complete=session_complete,
        message=(
            "Interview complete!" if session_complete
            else f"{PHASE_LABELS.get(data.phase, data.phase)} submitted → {next_phase_label}"
        ),
    )


def _next_server_phase(current_phase: str, state: Dict) -> str:
    """Determine the next server phase after submitting a navigable phase batch."""
    submitted = set(state.get("submitted_phases", []))
    submitted.add(current_phase)

    mcq_done = "aptitude_mcq" in submitted and "role_mcq" in submitted
    adaptive_done = "adaptive" in submitted
    coding_done = "coding" in submitted

    if not mcq_done:
        # Still waiting for the other MCQ phase
        return "role_mcq" if current_phase == "aptitude_mcq" else "aptitude_mcq"
    if not adaptive_done:
        return "adaptive"
    if ENABLE_CODING_PHASE and not coding_done:
        return "coding"
    return "complete"


# ── Submit Answer (Adaptive phase — sequential) ─────────────────────────────────────────

@router.post("/answer", response_model=SubmitAnswerResponse)
async def submit_answer(
    data: SubmitAnswerRequest,
    db:   AsyncIOMotorDatabase = Depends(get_mongo_db),
    redis=Depends(get_redis),
    current_user=Depends(get_current_user),
):
    session = await db.sessions.find_one({"_id": data.session_id, "user_id": current_user["_id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session["status"] != "active":
        return SubmitAnswerResponse(
            evaluation={"status": "completed"},
            next_question=None,
            session_complete=True,
            message="Session already completed",
            phase="complete",
            phase_label="Complete",
            overall_progress=len(session.get("answers", [])),
        )

    state = await _load_state(redis, data.session_id)
    if not state:
        raise HTTPException(status_code=400, detail="Session state expired. Please start a new interview.")

    phase       = state["phase"]
    phase_index = state["phase_index"]
    q_id        = data.question_id

    # Fetch question doc (bank question, or one Gemini wrote for this session)
    q_doc = await _question_doc(db, state, q_id)

    # ── Build answer record based on phase ────────────────────────────────────
    if phase in ("aptitude_mcq", "role_mcq"):
        answer_record, evaluation = await _score_mcq(data, q_doc, phase)
    elif phase == "adaptive":
        answer_record, evaluation = await _score_adaptive(data, q_doc, state)
        # Update adaptive difficulty
        last_composite = answer_record.get("composite_score", 5.0)
        state["adaptive_rolling_scores"].append(last_composite)
        if len(state["adaptive_rolling_scores"]) > 3:
            state["adaptive_rolling_scores"] = state["adaptive_rolling_scores"][-3:]
        avg = sum(state["adaptive_rolling_scores"]) / len(state["adaptive_rolling_scores"])
        if avg >= 7.5:
            state["adaptive_difficulty"] = "hard"
        elif avg >= 5.0:
            state["adaptive_difficulty"] = "medium"
        else:
            state["adaptive_difficulty"] = "easy"
        # Let Gemini write the next deep-dive question from the answers so far
        state.setdefault("adaptive_history", []).append({
            "question": answer_record.get("question_text", ""),
            "answer": data.answer_text,
            "topic": answer_record.get("topic"),
            "score": last_composite,
            "missed_keywords": answer_record.get("missed_keywords", []),
        })
        await _generate_next_adaptive_question(state)
    else:  # coding
        answer_record, evaluation = await _score_coding(data, q_doc, phase)

    # ── Persist answer ────────────────────────────────────────────────────────
    push = {"answers": answer_record}
    if answer_record.get("prosodic_score") is not None:
        # Feeds the session's confidence indicator on the results page
        push["prosodic_scores"] = answer_record["prosodic_score"]
    await db.sessions.update_one({"_id": data.session_id}, {"$push": push})

    # ── Advance to next question ───────────────────────────────────────────────
    state["phase_index"]        += 1
    state["questions_answered"] += 1
    next_q, next_phase = await _get_next_question(db, state)

    # Update state
    state["phase"] = next_phase if next_q else "complete"
    await _save_state(redis, data.session_id, state)

    # ── Session complete ───────────────────────────────────────────────────────
    session_complete = next_q is None
    if session_complete:
        await db.sessions.update_one(
            {"_id": data.session_id},
            {"$set": {"status": "completed", "completed_at": datetime.utcnow()}},
        )

    return SubmitAnswerResponse(
        evaluation=evaluation,
        next_question=next_q,
        session_complete=session_complete,
        message=f"Phase transition → {PHASE_LABELS.get(next_phase, '')}" if next_q and next_phase != phase else "",
        phase=next_phase or phase,
        phase_label=PHASE_LABELS.get(next_phase or phase, ""),
        overall_progress=state["questions_answered"],
    )


# ── Phase Scoring Helpers ──────────────────────────────────────────────────

async def _score_mcq_single(
    data: SingleAnswerPayload,
    q_doc: Optional[Dict],
    phase: str,
) -> tuple:
    """Score a single MCQ answer silently (correct_option never exposed to caller)."""
    correct_option = q_doc.get("correct_option") if q_doc else None
    selected       = (data.selected_option or "").strip().upper()
    is_correct     = bool(selected and correct_option and selected == correct_option.upper())
    composite      = 10.0 if is_correct else 0.0

    answer_record = {
        "question_id":    data.question_id,
        "question_text":  _display_question_text(q_doc) if q_doc else "",
        "topic":          q_doc.get("topic", "General") if q_doc else "General",
        "difficulty":     q_doc.get("difficulty", "medium") if q_doc else "medium",
        "question_type":  phase,
        "phase":          phase,
        "answer_text":    selected,
        "selected_option": selected,
        "correct_option":  correct_option,  # stored in DB, NOT returned to frontend
        "is_correct":      is_correct,
        "composite_score": composite,
        "keyword_score":   0.0,
        "semantic_score":  0.0,
        "llm_score":       0.0,
        "coding_score":    0.0,
        "matched_keywords": [],
        "missed_keywords":  [],
        "answered_at":     datetime.utcnow(),
    }
    # Evaluation dict returned to frontend: NO correct_option, NO is_correct
    evaluation = {
        "type":     "mcq",
        "answered": True,
    }
    return answer_record, evaluation


async def _score_mcq(
    data: SubmitAnswerRequest,
    q_doc: Optional[Dict],
    phase: str,
) -> tuple:
    """Legacy wrapper: score an MCQ from a SubmitAnswerRequest."""
    payload = SingleAnswerPayload(
        question_id=data.question_id,
        answer_text=data.answer_text,
        selected_option=data.selected_option,
    )
    return await _score_mcq_single(payload, q_doc, phase)


async def _score_adaptive(
    data: SubmitAnswerRequest,
    q_doc: Optional[Dict],
    state: Dict,
) -> tuple:
    """NLP-evaluate an adaptive open-ended answer."""
    expected_keywords = q_doc.get("expected_keywords", []) if q_doc else []
    ideal_answer      = q_doc.get("ideal_answer", "")      if q_doc else ""
    topic             = q_doc.get("topic", "General")       if q_doc else "General"
    question_text     = q_doc.get("question", "")           if q_doc else ""

    eval_result = await nlp_evaluator.evaluate_answer_full(
        question=question_text,
        answer=data.answer_text,
        topic=topic,
        expected_keywords=expected_keywords,
        ideal_answer=ideal_answer,
        use_llm=False,
    )

    # Voice confidence (Librosa) for a spoken answer. Typed answers have no audio
    # and get the neutral 5.0, so they're neither rewarded nor penalised.
    voice = (state.get("voice_features") or {}).get(data.question_id)
    prosodic_score = voice["confidence_score"] if voice else None

    composite = scoring_engine.compute_composite_score(
        keyword_score=eval_result["keyword_score"],
        semantic_score=eval_result["semantic_score"],
        llm_score=eval_result.get("llm_score", eval_result["keyword_score"]),
        prosodic_score=prosodic_score if prosodic_score is not None else 5.0,
    )

    answer_record = {
        "question_id":    data.question_id,
        "question_text":  question_text,
        "topic":          topic,
        "difficulty":     q_doc.get("difficulty", "medium") if q_doc else state.get("adaptive_difficulty", "medium"),
        "question_type":  "technical",
        "phase":          "adaptive",
        "answer_text":    data.answer_text,
        "selected_option": None,
        "correct_option":  None,
        "is_correct":      None,
        "keyword_score":   eval_result["keyword_score"],
        "semantic_score":  eval_result["semantic_score"],
        "llm_score":       eval_result.get("llm_score", 5.0),
        "coding_score":    0.0,
        "composite_score": composite,
        "matched_keywords": eval_result.get("matched_keywords", []),
        "missed_keywords":  eval_result.get("missed_keywords", []),
        "prosodic_score":   prosodic_score,
        "voice_features":   voice,
        "question_source":  "gemini" if (q_doc or {}).get("generated") else "bank",
        "answered_at":     datetime.utcnow(),
    }
    evaluation = {
        "type":             "adaptive",
        "voice_confidence": prosodic_score,
        "keyword_score":    eval_result["keyword_score"],
        "semantic_score":   eval_result["semantic_score"],
        "composite_score":  composite,
        "matched_keywords": eval_result.get("matched_keywords", []),
        "missed_keywords":  eval_result.get("missed_keywords", []),
    }
    return answer_record, evaluation


async def _score_coding_single(
    data: SingleAnswerPayload,
    q_doc: Optional[Dict],
) -> tuple:
    """Run code via Piston and score (single coding question)."""
    language = data.language or "python"
    q_doc = q_doc or {}
    # Grade against visible + hidden test cases
    result = await piston_service.evaluate_test_cases(
        source_code=data.answer_text,
        language=language,
        test_cases=q_doc.get("test_cases", []),
        method_name=q_doc.get("method_name"),
        compare=q_doc.get("compare", "exact"),
        arg_types=q_doc.get("arg_types"),
        return_type=q_doc.get("return_type"),
        include_hidden=True,
    )
    coding_score_10 = piston_service.calculate_coding_score(result)

    answer_record = {
        "question_id":    data.question_id,
        "question_text":  _display_question_text(q_doc) if q_doc else "",
        "topic":          q_doc.get("topic", "Coding") if q_doc else "Coding",
        "difficulty":     q_doc.get("difficulty", "medium") if q_doc else "medium",
        "question_type":  "coding",
        "phase":          "coding",
        "answer_text":    data.answer_text[:2000],
        "selected_option": None,
        "correct_option":  None,
        "is_correct":      None,
        "keyword_score":   0.0,
        "semantic_score":  0.0,
        "llm_score":       0.0,
        "coding_score":    coding_score_10,
        "composite_score": coding_score_10,
        "matched_keywords": [],
        "missed_keywords":  [],
        "code_submission": data.answer_text[:2000],
        "code_language":   language,
        "piston_result":   result,
        "answered_at":     datetime.utcnow(),
    }
    evaluation = {
        "type":          "coding",
        "status":        result.get("verdict", ""),
        "stdout":        result.get("stdout", ""),
        "stderr":        result.get("stderr", ""),
        "compile_output": result.get("compile_output", ""),
        "coding_score":  coding_score_10,
        "accepted":      result.get("accepted", False),
        "tests_passed":  result.get("passed"),
        "tests_total":   result.get("total"),
        "hidden_passed": result.get("hidden_passed"),
        "hidden_total":  result.get("hidden_total"),
    }
    return answer_record, evaluation


async def _score_coding(
    data: SubmitAnswerRequest,
    q_doc: Optional[Dict],
    phase: str,
) -> tuple:
    """Legacy wrapper: run code via Piston from a SubmitAnswerRequest."""
    payload = SingleAnswerPayload(
        question_id=data.question_id,
        answer_text=data.answer_text,
        language=data.language,
    )
    return await _score_coding_single(payload, q_doc)


# ── Next Question Logic ────────────────────────────────────────────────────────

async def _get_next_question(
    db,
    state: Dict,
) -> tuple:
    """
    Determine the next question given the updated state (phase_index already incremented).
    Returns (QuestionResponse | None, phase_str).
    """
    phase         = state["phase"]
    phase_index   = state["phase_index"]
    questions     = state["questions"]    # {phase: [id, ...]}
    q_answered    = state["questions_answered"]

    # Try current phase first
    ids = questions.get(phase, [])
    if phase_index < len(ids):
        q_doc = await _question_doc(db, state, ids[phase_index])
        if q_doc:
            total_in = PHASE_SIZES[phase]
            return _build_q_response(q_doc, phase, phase_index + 1, total_in, q_answered), phase

    # Advance to next phase (skip navigable phases — they are handled via /batch-answers)
    current_idx = PHASE_ORDER.index(phase) if phase in PHASE_ORDER else -1
    for next_phase in PHASE_ORDER[current_idx + 1:]:
        if next_phase == "coding" and phase == "adaptive":
            # Adaptive is finished: hand over to the coding round. The frontend
            # already has the coding questions; it switches when it sees phase "coding".
            return await _start_coding_phase(state, questions, q_answered, db)
        if next_phase in NAVIGABLE_PHASES:
            continue  # navigable phases are submitted via /batch-answers
        state["phase"]       = next_phase
        state["phase_index"] = 0
        next_ids = questions.get(next_phase, [])
        if next_ids:
            q_doc = await db.questions.find_one({"_id": next_ids[0]})
            if q_doc:
                total_in = PHASE_SIZES[next_phase]
                return _build_q_response(q_doc, next_phase, 1, total_in, q_answered), next_phase

    return None, "complete"


async def _start_coding_phase(state: Dict, questions: Dict, q_answered: int, db) -> tuple:
    """Mark the adaptive section done and move the session to the coding round."""
    if "adaptive" not in state.setdefault("submitted_phases", []):
        state["submitted_phases"].append("adaptive")
    state["phase"] = "coding"
    state["phase_index"] = 0
    coding_ids = questions.get("coding", [])
    if coding_ids:
        q_doc = await db.questions.find_one({"_id": coding_ids[0]})
        if q_doc:
            return _build_q_response(q_doc, "coding", 1, PHASE_SIZES["coding"], q_answered), "coding"
    return None, "complete"


# ── Section time-out (adaptive) ─────────────────────────────────────────────────

@router.post("/section-timeout", response_model=SubmitAnswerResponse)
async def section_timeout(
    data: SectionTimeoutRequest,
    db:   AsyncIOMotorDatabase = Depends(get_mongo_db),
    redis=Depends(get_redis),
    current_user=Depends(get_current_user),
):
    """
    Called when the adaptive section's timer runs out. Unanswered adaptive
    questions are skipped and the session moves on to the coding round
    (or completes when there is no coding round).
    """
    session = await db.sessions.find_one({"_id": data.session_id, "user_id": current_user["_id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session["status"] != "active":
        return SubmitAnswerResponse(
            evaluation={"status": "completed"}, next_question=None,
            session_complete=True, message="Session already completed",
        )
    state = await _load_state(redis, data.session_id)
    if not state:
        raise HTTPException(status_code=400, detail="Session state expired. Please start a new interview.")
    if data.phase != "adaptive" or state.get("phase") != "adaptive":
        raise HTTPException(status_code=400, detail="Only the active adaptive section can time out here.")

    next_q, next_phase = (None, "complete")
    if ENABLE_CODING_PHASE:
        next_q, next_phase = await _start_coding_phase(
            state, state["questions"], state["questions_answered"], db
        )
    if next_q is None:
        state["phase"] = "complete"
        await db.sessions.update_one(
            {"_id": data.session_id},
            {"$set": {"status": "completed", "completed_at": datetime.utcnow()}},
        )
    await _save_state(redis, data.session_id, state)
    return SubmitAnswerResponse(
        evaluation={"status": "time_up"},
        next_question=next_q,
        session_complete=next_q is None,
        message="Time's up for the Technical Deep-Dive.",
        phase=next_phase,
        phase_label=PHASE_LABELS.get(next_phase, ""),
        overall_progress=state["questions_answered"],
    )


# ── Voice analysis (Librosa) for spoken deep-dive answers ─────────────────────

MAX_VOICE_UPLOAD_BYTES = 15 * 1024 * 1024   # ~7 min of 16 kHz mono WAV


@router.post("/voice-analysis")
async def voice_analysis(
    session_id: str = Form(...),
    question_id: str = Form(...),
    audio: UploadFile = File(...),
    db:   AsyncIOMotorDatabase = Depends(get_mongo_db),
    redis=Depends(get_redis),
    current_user=Depends(get_current_user),
):
    """
    Analyze the recording of a spoken deep-dive answer (16 kHz mono WAV) with
    Librosa: pitch variation, speech rate and pauses -> confidence score 0-10.
    The result is kept server-side and used when that answer is submitted.
    """
    session = await db.sessions.find_one({"_id": session_id, "user_id": current_user["_id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.get("status") != "active":
        raise HTTPException(status_code=400, detail="Session already completed")
    state = await _load_state(redis, session_id)
    if not state:
        raise HTTPException(status_code=400, detail="Session state expired. Please start a new interview.")
    ids = state["questions"].get("adaptive", [])
    idx = state.get("phase_index", 0)
    if state.get("phase") != "adaptive" or idx >= len(ids) or ids[idx] != question_id:
        raise HTTPException(status_code=400, detail="Voice analysis is only for the current deep-dive question.")

    audio_bytes = await audio.read(MAX_VOICE_UPLOAD_BYTES + 1)
    if len(audio_bytes) > MAX_VOICE_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Recording is too long.")
    if len(audio_bytes) < 1000:
        raise HTTPException(status_code=400, detail="Recording is empty.")

    # Librosa is CPU-bound; keep it off the event loop
    features = await asyncio.to_thread(analyze_audio, audio_bytes)
    if features.get("duration_seconds", 0) < 1.0:
        return {"analyzed": False, "reason": "Recording too short or unreadable", **features}

    state = await _load_state(redis, session_id)   # re-read: an answer may have landed meanwhile
    cur_ids = (state or {}).get("questions", {}).get("adaptive", [])
    if (not state or state.get("phase") != "adaptive" or state.get("phase_index") != idx
            or idx >= len(cur_ids) or cur_ids[idx] != question_id):
        return {"analyzed": False, "reason": "Question already answered", **features}
    state.setdefault("voice_features", {})[question_id] = features
    await _save_state(redis, session_id, state)
    return {"analyzed": True, **features}


# ── Resume after a page refresh ───────────────────────────────────────────────

@router.get("/{session_id}/resume")
async def resume_session(
    session_id: str,
    db: AsyncIOMotorDatabase = Depends(get_mongo_db),
    redis=Depends(get_redis),
    current_user=Depends(get_current_user),
):
    """
    Everything the interview page needs to pick up where it was after a reload:
    the navigable questions (hidden tests stripped), the server-side phase, the
    current deep-dive question and the section time limits.
    """
    session = await db.sessions.find_one({"_id": session_id, "user_id": current_user["_id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.get("status") != "active":
        return {"status": session.get("status", "completed")}

    state = await _load_state(redis, session_id)
    if not state:
        raise HTTPException(status_code=410, detail="This interview can no longer be resumed. Please start a new interview.")

    questions = state.get("questions", {})
    phase = state.get("phase", "aptitude_mcq")
    phase_index = state.get("phase_index", 0)

    current_adaptive = None
    if phase == "adaptive":
        ids = questions.get("adaptive", [])
        if phase_index < len(ids):
            q_doc = await _question_doc(db, state, ids[phase_index])
            if q_doc:
                current_adaptive = _build_q_response(
                    q_doc, "adaptive", phase_index + 1, PHASE_SIZES["adaptive"], state.get("questions_answered", 0)
                )

    return {
        "status": "active",
        "phase": phase,
        "submitted_phases": state.get("submitted_phases", []),
        "all_navigable_questions": await _fetch_navigable_questions(db, questions),
        "current_adaptive_question": current_adaptive,
        "adaptive_index": phase_index if phase == "adaptive" else 0,
        "section_time_limits": state.get("section_time_limits") or session.get("section_time_limits", {}),
    }


# ── Get Session ────────────────────────────────────────────────────────────────

@router.get("/{session_id}")
async def get_session(
    session_id: str,
    db: AsyncIOMotorDatabase = Depends(get_mongo_db),
    current_user=Depends(get_current_user),
):
    session = await db.sessions.find_one({"_id": session_id, "user_id": current_user["_id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    session["id"] = session.pop("_id")
    session.pop("live_state", None)
    # Strip correct_option from answers before returning
    for ans in session.get("answers", []):
        ans.pop("correct_option", None)
    return session


@router.get("")
@router.get("/")
async def list_sessions(
    skip: int = 0,
    limit: int = 50,
    db: AsyncIOMotorDatabase = Depends(get_mongo_db),
    current_user=Depends(get_current_user),
):
    sessions = await db.sessions.find({"user_id": current_user["_id"]}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    for s in sessions:
        s["id"] = s.pop("_id")
        s.pop("live_state", None)
    return sessions



