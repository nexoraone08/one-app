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
    emit(f"ASSERT C-004.a1 {'PASS' if ok else 'FAIL'}: GET /api/ health status — saw {r.status_code} {r.text[:120]!r}")
    emit("CASE C-004 " + ("PASS" if ok else "FAIL"))
    unauth = requests.get(BASE + "/api/clients", timeout=20)
    ok2 = unauth.status_code in (401, 503)
    emit(f"ASSERT C-006.a2 {'PASS' if ok2 else 'FAIL'}: unauthenticated clients refusal — saw {unauth.status_code} {unauth.text[:120]!r}")
    emit("CASE C-006 " + ("PASS" if ok2 else "FAIL"))

def test_public_catalog_unknown_slug_is_treatable():
    r = requests.get(BASE + "/api/public/catalog/TEST_shard_b_missing", timeout=20)
    ok = r.status_code == 404 and "Catálogo" in r.text
    emit(f"ASSERT C-033.a5 {'PASS' if ok else 'FAIL'}: unknown public catalog is readable 404 — saw {r.status_code} {r.text[:160]!r}")
    emit("CASE C-033 " + ("PASS" if ok else "FAIL"))