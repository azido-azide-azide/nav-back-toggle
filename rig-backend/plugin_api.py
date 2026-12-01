"""nav-back-toggle rig-side backend: skills-catalog keep-warm.

Why: the dashboard's Capabilities page opens slowly after any idle gap because
``tools.skills_tool._SKILLS_CACHE`` is a PER-PROCESS cache with a 30s TTL plus
a directory signature; a cold ``find_all_skills`` rebuild measured ~675ms on
this rig (63 skills) and the profile scope swap (``?profile=``) thrashes the
single global entry, so the last-scanned profile is the only warm one.

What: a daemon thread (started at first authenticated ``/ping`` via the web
server's hot-mount path — no dashboard restart needed) re-runs the two
read-only scans the Capabilities mount needs, every ~22s, in the scope of the
profile the desktop last pinged for (falls back to the launch home). Read-only
calls into stable public tools; no monkey-patching, no writes.

Endpoints (auth-gated like every plugin API route):
  GET /api/plugins/nav-back-toggle/ping[?profile=<p>]  -> status snapshot;
      records the pinged profile as the next warm target.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from pathlib import Path

from fastapi import APIRouter, Request

router = APIRouter()
_log = logging.getLogger("nav-back-toggle.warm")

WARM_INTERVAL_SECONDS = 22.0

_state = {
    "target_profile": None,   # None = launch home (no scope override)
    "cycles": 0,
    "last_ms": None,
    "last_error": None,
    "last_ok_at": None,
    "started_at": time.time(),
}
_lock = threading.Lock()
_thread_started = False


def _hermes_home():
    from hermes_constants import get_hermes_home

    return get_hermes_home()


def _warm_once(profile):
    """One read-only warm cycle in the given profile scope."""
    from tools.skills_tool import find_all_skills

    if profile:
        # Same request seam the /api/skills route uses (contextvar + SKILLS_DIR
        # retarget under a lock). Imported lazily; present in the dashboard.
        from hermes_cli.web_server_profiles import _profile_scope

        with _profile_scope(profile):
            find_all_skills(skip_disabled=True)
    else:
        find_all_skills(skip_disabled=True)

    try:
        from tools.skills_hub_official import OptionalSkillSource

        OptionalSkillSource().list_local()
    except Exception:
        # Official-catalog warm is a bonus (~60ms); its failure must not kill
        # the skills-list warm which is the 675ms payoff.
        _log.debug("official catalog warm failed", exc_info=True)


def _default_target() -> str | None:
    """Fallback warm target: the most recently active profile by state.db
    mtime (sessions write on activity), else the launch home (None)."""
    try:
        home = Path(_hermes_home())
        profiles_dir = home / "profiles"
        best, best_mtime = None, 0.0
        if profiles_dir.is_dir():
            for p in profiles_dir.iterdir():
                db = p / "state.db"
                try:
                    m = db.stat().st_mtime
                except OSError:
                    continue
                if m > best_mtime:
                    best, best_mtime = p.name, m
        return best
    except Exception:
        return None


def _loop():
    while True:
        with _lock:
            profile = _state["target_profile"] or _default_target()
        try:
            t0 = time.perf_counter()
            _warm_once(profile)
            with _lock:
                _state["cycles"] += 1
                _state["last_ms"] = round((time.perf_counter() - t0) * 1000, 1)
                _state["last_ok_at"] = time.time()
                _state["last_error"] = None
        except Exception as exc:  # never let a transient scope/IO error kill the thread
            with _lock:
                _state["last_error"] = f"{type(exc).__name__}: {exc}"
            _log.warning("skills warm cycle failed: %s", exc)
        time.sleep(WARM_INTERVAL_SECONDS)


def _ensure_thread() -> None:
    global _thread_started
    with _lock:
        if _thread_started:
            return
        _thread_started = True
    threading.Thread(target=_loop, name="navbt-skills-warm", daemon=True).start()
    _log.info("skills keep-warm thread started (interval %ss)", WARM_INTERVAL_SECONDS)


@router.get("/ping")
async def ping(request: Request):
    """Liveness + control: records ?profile= as the warm target and ensures
    the thread is running (this route's import is the mount moment).

    Desktop clients also carry ?gen=<build>&h=<current route>: logged once
    per CHANGE so the rig can tell which plugin build the user actually runs
    and what their UI was showing, without log spam."""
    gen = request.query_params.get("gen")
    seen = (gen, request.query_params.get("h"))
    with _lock:
        fresh = seen != _state.get("last_seen_client")
        if fresh:
            _state["last_seen_client"] = seen
    if fresh:
        _log.info("warm-ping from gen=%s route=%s", gen, seen[1])
    profile = request.query_params.get("profile")
    if profile:
        cleaned = profile.strip()
        # Conservative shape check; unknown names are still fine as scopes
        # (the request seam validates), but never accept path characters.
        if cleaned and all(c.isalnum() or c in "-_." for c in cleaned):
            with _lock:
                _state["target_profile"] = cleaned
    _ensure_thread()
    with _lock:
        snapshot = {
            "ok": True,
            "warm_interval_s": WARM_INTERVAL_SECONDS,
            "pid": os.getpid(),
            **{k: v for k, v in _state.items() if k != "started_at"},
            "uptime_s": round(time.time() - _state["started_at"]),
        }
    return snapshot


# Thread starts at MOUNT too (boot sweep), not only on first ping: a restart
# alone keeps the Capabilities cache warm even before the desktop reconnects.
_ensure_thread()
