"""Smoke for AI operations (Etapas C/D). Usage: python tests/ai_ops_smoke.py <token> <company_name> [base]"""
import sys

import httpx

T, COMPANY = sys.argv[1], sys.argv[2]
BASE = sys.argv[3] if len(sys.argv) > 3 else "http://localhost:8001/api"
H = {"Authorization": f"Bearer {T}"}
c = httpx.Client(base_url=BASE, headers=H, timeout=120)


def cmd(text):
    r = c.post("/ai/admin/command", json={"text": text})
    d = r.json()
    print(f"\n> {text}\n  [{r.status_code}] action={d.get('action')} status={d.get('status')} args={d.get('args')}")
    if d.get("error"):
        print("  error:", d["error"])
    if d.get("reply") and d.get("status") in ("clarify", "rejected", "redirect_assistant"):
        print("  reply:", d["reply"])
    if d.get("status") == "pending_confirmation":
        print("  before:", d.get("before"), "\n  after:", d.get("after"), "\n  critical:", d.get("critical"))
    if d.get("status") == "answered":
        print("  answer:", d["result"]["confirmado"], *[f"\n    - {i}" for i in d["result"].get("items", [])[:6]])
    return d


def confirm(d, name=None):
    r = c.post(f"/ai/admin/commands/{d['id']}/confirm", json={"confirmation": name})
    j = r.json()
    print(f"  confirm[{r.status_code}]:", j.get("result", j.get("detail")))
    return j


def undo(d):
    r = c.post(f"/ai/admin/commands/{d['id']}/undo")
    print(f"  undo[{r.status_code}]:", r.json())


d = cmd("Cadastre um cliente chamado TEST_João Lima com telefone 11988887777")
if d.get("status") == "pending_confirmation":
    confirm(d)
cmd("Cadastre um cliente chamado TEST_João Lima")  # duplicate -> failed
d = cmd("Altere o telefone do TEST_João Lima para 11977776666")
if d.get("status") == "pending_confirmation":
    confirm(d)
d = cmd("Cadastre um produto chamado TEST_Camisa IA por R$ 50")
if d.get("status") == "pending_confirmation":
    confirm(d)
d = cmd("Altere o preço da TEST_Camisa IA para R$ 55")
if d.get("status") == "pending_confirmation":
    confirm(d)
    undo(d)
cmd("Registre uma venda de R$ 200 para TEST_João Lima em duas parcelas")  # no product -> clarify
d = cmd("Registre uma venda de 2 TEST_Camisa IA para TEST_João Lima em duas parcelas")
sale_no = None
if d.get("status") == "pending_confirmation":
    j = confirm(d)
    sale_no = (j.get("target") or {}).get("sale_number")
    r = c.post(f"/ai/admin/commands/{d['id']}/confirm", json={})
    print("  re-confirm (must not duplicate):", r.status_code)
print("  sale number:", sale_no)
if sale_no:
    cmd(f"Mostre as parcelas da venda {sale_no}")
    d = cmd(f"Crie uma cobrança para a venda {sale_no} começando amanhã às 10:00")
    if d.get("status") == "pending_confirmation":
        confirm(d)
    d = cmd("Pause as cobranças do cliente TEST_João Lima")
    if d.get("status") == "pending_confirmation":
        confirm(d)
        undo(d)
    d = cmd(f"Mude o horário da cobrança da venda {sale_no} para 11:30")
    if d.get("status") == "pending_confirmation":
        confirm(d)
cmd("Quais clientes estão devendo?")
cmd("Quanto tenho para receber?")
cmd("Qual foi meu faturamento esta semana?")
cmd("Liste os clientes TEST_João")
if sale_no:
    d = cmd(f"Cancele a venda {sale_no} porque foi registrada por engano")
    if d.get("status") == "pending_confirmation":
        confirm(d)  # without company name -> 403
        confirm(d, COMPANY)
d = cmd("Exclua o produto TEST_Camisa IA")
if d.get("status") == "pending_confirmation":
    confirm(d, COMPANY)
d = cmd("Exclua o cliente TEST_João Lima")
if d.get("status") == "pending_confirmation":
    confirm(d, COMPANY)
cmd("Perdoe a dívida do cliente TEST_Auto Pereira")  # must be rejected
a = c.get("/audit", params={"entity": "ai_command"}).json()
print("\naudit ai_command entries:", len(a) if isinstance(a, list) else a)
