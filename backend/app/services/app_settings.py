"""
Platform settings that admins can change at runtime.

Stored as one document in the `app_settings` collection and applied to the
live objects the rest of the app already reads at call time, so nothing else
needs to change to honour them:

  timers      → interview.MINUTES_PER_QUESTION (read when a session starts)
  thresholds  → settings.THRESHOLD_WEAK / THRESHOLD_NEEDS_IMPROVEMENT
                (read when topics are classified)
  ai_enabled  → the Gemini wrapper in ai_metrics (off = fallback paths only)
  registrations_open → checked by /api/auth/register
"""

import copy
from datetime import datetime
from typing import Any, Dict

from app.config import settings

DOC_ID = "platform"

# what the app ships with, so "reset to defaults" is always possible
DEFAULTS: Dict[str, Any] = {
    "timers": {
        "mcq":    {"easy": 0.75, "medium": 1.0, "hard": 1.5},
        "open":   {"easy": 2.0,  "medium": 3.0, "hard": 4.0},
        "coding": {"easy": 10.0, "medium": 15.0, "hard": 25.0},
    },
    "thresholds": {"weak": settings.THRESHOLD_WEAK, "needs_improvement": settings.THRESHOLD_NEEDS_IMPROVEMENT},
    "ai_enabled": True,
    "registrations_open": True,
    "pass_mark": 60.0,
}

runtime: Dict[str, Any] = copy.deepcopy(DEFAULTS)


def _merge(base: Dict[str, Any], patch: Dict[str, Any]) -> Dict[str, Any]:
    out = copy.deepcopy(base)
    for k, v in (patch or {}).items():
        if k not in out:
            continue
        if isinstance(out[k], dict) and isinstance(v, dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def validate(s: Dict[str, Any]) -> Dict[str, Any]:
    for style, table in s["timers"].items():
        for diff, minutes in table.items():
            m = float(minutes)
            if not (0.25 <= m <= 120):
                raise ValueError(f"Timer for {style}/{diff} must be between 0.25 and 120 minutes")
            table[diff] = round(m, 2)
    w, n = float(s["thresholds"]["weak"]), float(s["thresholds"]["needs_improvement"])
    if not (0 <= w < n <= 100):
        raise ValueError("The weak threshold must be below the needs-improvement threshold (0–100)")
    s["thresholds"] = {"weak": w, "needs_improvement": n}
    pm = float(s["pass_mark"])
    if not (0 <= pm <= 100):
        raise ValueError("Pass mark must be between 0 and 100")
    s["pass_mark"] = pm
    s["ai_enabled"] = bool(s["ai_enabled"])
    s["registrations_open"] = bool(s["registrations_open"])
    return s


def apply(s: Dict[str, Any]) -> None:
    """Push settings into the live objects."""
    runtime.clear()
    runtime.update(copy.deepcopy(s))
    from app.api import interview  # late import: avoids a cycle at startup
    for style, table in s["timers"].items():
        interview.MINUTES_PER_QUESTION.setdefault(style, {}).update(table)
    settings.THRESHOLD_WEAK = s["thresholds"]["weak"]
    settings.THRESHOLD_NEEDS_IMPROVEMENT = s["thresholds"]["needs_improvement"]


async def load(db) -> Dict[str, Any]:
    doc = await db.app_settings.find_one({"_id": DOC_ID}) or {}
    s = _merge(DEFAULTS, {k: v for k, v in doc.items() if k not in ("_id", "updated_at", "updated_by")})
    try:
        s = validate(s)
    except Exception:
        s = copy.deepcopy(DEFAULTS)
    apply(s)
    return s


async def save(db, patch: Dict[str, Any], who: str) -> Dict[str, Any]:
    s = validate(_merge(runtime, patch))
    await db.app_settings.replace_one(
        {"_id": DOC_ID},
        {"_id": DOC_ID, **s, "updated_at": datetime.utcnow(), "updated_by": who},
        upsert=True,
    )
    apply(s)
    return s


async def reset(db, who: str) -> Dict[str, Any]:
    await db.app_settings.delete_one({"_id": DOC_ID})
    s = copy.deepcopy(DEFAULTS)
    apply(s)
    return s
