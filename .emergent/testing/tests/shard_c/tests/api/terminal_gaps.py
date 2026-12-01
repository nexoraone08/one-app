import os
from pathlib import Path

LOG = Path(os.environ["TESTING_VERDICT_LOG"])
LOG.parent.mkdir(parents=True, exist_ok=True)
LOG.touch(exist_ok=True)
cases = {
 "C-007":"BLOCKED: approved admin Google credential unavailable",
 "C-008":"BLOCKED: approved admin Google credential and 25 company fixtures unavailable",
 "C-009":"BLOCKED: case-owned ordinary Google persona unavailable",
 "C-016":"BLOCKED: no case-owned actor/fixtures; UI and API setup cannot reach requested sale state",
 "C-017":"BLOCKED: frozen clock and case-owned sale/payment seed unavailable",
 "C-018":"BLOCKED: case-owned company and concurrent-save fixture unavailable",
 "C-025":"BLOCKED: live AI owner/collection fixtures not seeded",
 "C-026":"BLOCKED: case-owned AI actors and historical sales/payment fixtures unavailable",
 "C-027":"BLOCKED: case-owned collection rules and AI owner unavailable",
 "C-034":"GAP: backup recovery and privacy retention/deletion surfaces are not implemented",
 "C-035":"BLOCKED: 25 platform companies/subscriptions cannot be seeded without admin fixture",
 "C-036":"BLOCKED: plan boundary and case-owned owner/customer fixture unavailable",
 "C-043":"BLOCKED: fresh owned Google session unavailable; public root was available",
 "C-044":"BLOCKED: 1000-row multi-entity fixture unavailable",
 "C-045":"BLOCKED: fresh owned race-session fixture unavailable",
}
for cid, reason in cases.items():
    status = reason.split(":",1)[0]
    line = f"CASE {cid} {status}: {reason.split(':',1)[1].strip()}"
    print(line); LOG.write_text(LOG.read_text() + line + "\n")