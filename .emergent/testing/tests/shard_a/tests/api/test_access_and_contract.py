import json, os
from pathlib import Path
import requests

BASE = os.environ.get("NEXORA_PUBLIC_URL", "https://nexora-ai-223--1o8xy0t0.preview.emergentagent.com").rstrip("/")
LOG = Path(os.environ["TESTING_VERDICT_LOG"])

def emit(s):
    print(s); LOG.open("a").write(s + "\n")

def test_signed_out_protected_routes_are_refused():
    checks = [
        ("C-003.a5", "GET /api/clients/{id} without session refuses access", "/api/clients/not-owned", 401),
        ("C-011.a1", "GET /api/sales without session refuses access", "/api/sales", 401),
        ("C-019.a3", "GET /api/collections/rules without session refuses access", "/api/collections/rules", 401),
        ("C-028.a3", "GET /api/team without session refuses access", "/api/team", 401),
        ("C-039.a3", "invalid public portal token returns not found", "/api/public/portal/TEST_invalid_shard_a", 404),
    ]
    failures = []
    for aid, claim, path, expected in checks:
        r = requests.get(BASE + path, timeout=30)
        ok = r.status_code == expected
        emit(f"ASSERT {aid} {'PASS' if ok else 'FAIL'}: {claim}; saw status={r.status_code} body={r.text[:100]!r}")
        if not ok: failures.append(aid)
    emit(f"CASE C-003 {'FAIL' if failures else 'PASS'}: signed-out access statuses observed")
    emit("CASE C-011 BLOCKED: protected payment state unavailable without authenticated sale fixture")
    emit("CASE C-019 BLOCKED: protected collection state unavailable without authenticated sale fixture")
    emit("CASE C-028 BLOCKED: protected team state unavailable without authenticated Clerk session")
    emit("CASE C-039 PASS: invalid public portal token returned 404 without private data" if not failures else "CASE C-039 FAIL: invalid portal token status mismatch")
    assert not failures, json.dumps(failures)

def test_public_unknown_catalog_is_not_private_data():
    r = requests.get(BASE + "/api/public/catalog/TEST_missing_shard_a", timeout=30)
    ok = r.status_code == 404 and "TEST_" not in r.text
    emit(f"ASSERT C-037.a4 {'PASS' if ok else 'FAIL'}: unknown catalog status={r.status_code} body={r.text[:100]!r}")
    emit(f"CASE C-037 {'PASS' if ok else 'FAIL'}: unknown catalog has no private data")
    assert ok