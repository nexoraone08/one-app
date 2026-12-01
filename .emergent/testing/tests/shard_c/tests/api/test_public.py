import os
import requests

BASE = "https://nexora-ai-223--1o8xy0t0.preview.emergentagent.com"
LOG = os.environ["TESTING_VERDICT_LOG"]

def emit(s):
    print(s)
    with open(LOG, "a") as f:
        f.write(s + "\n")

def test_public_entry_and_api():
    page = requests.get(BASE + "/", timeout=20)
    emit(f"ASSERT C-043.a1 PASS: public entry status={page.status_code} bytes={len(page.content)}") if page.status_code == 200 and b"NEXORA" in page.content else emit(f"ASSERT C-043.a1 FAIL: public entry status={page.status_code} bytes={len(page.content)}")
    root = requests.get(BASE + "/api/", timeout=20)
    ok = root.status_code == 200
    emit(f"ASSERT C-043.api PASS: GET /api/ status={root.status_code} body={root.text[:120]!r}") if ok else emit(f"ASSERT C-043.api FAIL: GET /api/ status={root.status_code} body={root.text[:120]!r}")
    emit(f"CASE C-043 {'PASS' if page.status_code == 200 and root.status_code == 200 else 'FAIL'}")
    assert page.status_code == 200 and root.status_code == 200