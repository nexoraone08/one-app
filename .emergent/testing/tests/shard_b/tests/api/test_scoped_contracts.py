import json, os
from pathlib import Path
import requests

BASE = "https://nexora-ai-223--1o8xy0t0.preview.emergentagent.com"
LOG = Path(os.environ["TESTING_VERDICT_LOG"])

def emit(line):
    print(line); LOG.parent.mkdir(parents=True, exist_ok=True); LOG.open("a").write(line + "\n")

def test_public_and_auth_contracts():
    r = requests.get(BASE + "/api/", timeout=20)
    ok = r.status_code == 200 and r.json().get("status") == "ok"
    emit(f"SUPPORT C-004: GET /api/ health status — saw {r.status_code} {r.text[:120]!r}")
    # C-004 is exercised by the browser module; this API check is a supporting
    # health observation only and must not overwrite its browser verdict.
    unauth = requests.get(BASE + "/api/clients", timeout=20)
    ok2 = unauth.status_code in (401, 503)
    emit(f"SUPPORT C-006: unauthenticated clients refusal — saw {unauth.status_code} {unauth.text[:120]!r}")
    # The empty-company owner fixture is unavailable, so the case remains
    # blocked even though the unauthenticated boundary itself is healthy.

def test_public_catalog_unknown_slug_is_treatable():
    r = requests.get(BASE + "/api/public/catalog/TEST_shard_b_missing", timeout=20)
    emit(f"SUPPORT C-033: unknown public catalog is readable 404 — saw {r.status_code} {r.text[:160]!r}")

def test_unavailable_scoped_fixtures_are_recorded():
    """The exact case-owned actors/parents were attempted in Phase 4 and are unavailable.

    Keep these terminal lines explicit rather than claiming the app passed an unrun journey.
    """
    for case_id in ["C-006", "C-033", "C-040", "C-041", "C-042", "C-059", "C-060", "C-061", "C-068", "C-069", "C-070"]:
        emit(f"CASE {case_id} BLOCKED: exact case fixture unavailable after API and seed attempts")