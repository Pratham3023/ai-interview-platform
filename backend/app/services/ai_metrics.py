"""
AI call metrics and the runtime switches admins control.

`instrument(gemini_service)` wraps the service's single entry point (`_call`)
so every Gemini request is timed and counted without touching the service
itself. An empty reply means every model failed (or AI is switched off), and
the callers then fall back to the question bank / rule-based scoring, so it
is counted as a fallback.

Numbers are kept in memory and cover the time since the server started.
"""

import time
import threading
from collections import deque
from datetime import datetime
from typing import Any, Dict

_lock = threading.Lock()
_started = datetime.utcnow()
_totals = {"calls": 0, "ok": 0, "fallbacks": 0, "errors": 0, "disabled": 0}
_latencies = deque(maxlen=500)       # (unix seconds, ms, outcome)
_recent = deque(maxlen=40)           # recent events for the admin log

from app.services.app_settings import runtime  # admin switches (ai_enabled)


def _record(outcome: str, ms: float, prompt: str, note: str = ""):
    with _lock:
        _totals["calls"] += 1
        _totals[outcome] += 1
        now = time.time()
        _latencies.append((now, ms, outcome))
        _recent.appendleft({
            "at": datetime.utcnow().isoformat() + "Z",
            "outcome": outcome,
            "ms": round(ms),
            "prompt": (prompt or "").strip().replace("\n", " ")[:90],
            "note": note[:160],
        })


def instrument(service) -> None:
    original = service._call
    if getattr(original, "_instrumented", False):
        return

    def timed_call(prompt: str, *args, **kwargs):
        if not runtime.get("ai_enabled", True):
            _record("disabled", 0.0, prompt, "AI switched off in admin settings")
            return ""
        t0 = time.perf_counter()
        try:
            out = original(prompt, *args, **kwargs)
        except Exception as e:  # the service catches its own errors; this is a safety net
            _record("errors", (time.perf_counter() - t0) * 1000, prompt, str(e))
            raise
        ms = (time.perf_counter() - t0) * 1000
        if out:
            _record("ok", ms, prompt)
        else:
            _record("fallbacks", ms, prompt, "no model answered; used the fallback path")
        return out

    timed_call._instrumented = True
    service._call = timed_call


def snapshot(configured: bool) -> Dict[str, Any]:
    with _lock:
        lat = [ms for (_, ms, o) in _latencies if o == "ok"]
        lat_sorted = sorted(lat)
        p = lambda q: round(lat_sorted[min(len(lat_sorted) - 1, int(q * len(lat_sorted)))]) if lat_sorted else 0
        # per-minute buckets for the last hour
        now = time.time()
        buckets = {}
        for (t, ms, o) in _latencies:
            age = int((now - t) // 60)
            if age < 60:
                b = buckets.setdefault(59 - age, {"ok": 0, "fallbacks": 0, "errors": 0, "ms": []})
                if o in b:
                    b[o] += 1
                if o == "ok":
                    b["ms"].append(ms)
        timeline = []
        for i in range(60):
            b = buckets.get(i, {"ok": 0, "fallbacks": 0, "errors": 0, "ms": []})
            timeline.append({
                "minute": i - 59,
                "ok": b["ok"], "fallbacks": b["fallbacks"], "errors": b["errors"],
                "avg_ms": round(sum(b["ms"]) / len(b["ms"])) if b["ms"] else 0,
            })
        calls = _totals["calls"]
        return {
            "configured": configured,
            "enabled": runtime.get("ai_enabled", True),
            "since": _started.isoformat() + "Z",
            "totals": dict(_totals),
            "success_rate": round(100 * _totals["ok"] / calls, 1) if calls else None,
            "avg_ms": round(sum(lat) / len(lat)) if lat else 0,
            "p50_ms": p(0.5), "p95_ms": p(0.95),
            "timeline": timeline,
            "recent": list(_recent),
        }
