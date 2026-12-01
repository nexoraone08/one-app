"""AI operations on clients, products, sales and collections (Etapas C e D).

Same contract as lib/ai_admin.py: the model only proposes {action, args}. Here the backend
resolves names to real records, validates with the SAME Pydantic models the screens use, shows
before -> after, and (after the user confirms) executes through the existing route functions,
which re-check business rules and write the audit trail. Reads answer immediately.
Nothing here trusts text stored in records as instructions: names/notes are only data."""

import re
from datetime import date, timedelta

from fastapi import HTTPException
from pydantic import ValidationError

from lib.catalog import PAYMENT_METHODS
from lib.dates import today_iso
from lib.db import db
from lib.util import money
from models.schemas import (ClientIn, CollectionRuleIn, CollectionRuleUpdate, InstallmentIn, InstallmentReschedule,
                            ProductIn, SaleCancel, SaleCreate, SaleItemIn)

# ---- action catalog -------------------------------------------------------------------
WRITES = {
    "create_client": ("clients.manage", "Cadastrar cliente"),
    "update_client": ("clients.manage", "Alterar dados de cliente"),
    "archive_client": ("clients.manage", "Excluir (arquivar) cliente"),
    "create_product": ("products.manage", "Cadastrar produto"),
    "update_product": ("products.manage", "Alterar produto/preço"),
    "deactivate_product": ("products.manage", "Excluir (desativar) produto"),
    "create_sale": ("sales.create", "Registrar venda"),
    "reschedule_installment": ("sales.edit", "Alterar vencimento de parcela"),
    "cancel_sale": ("sales.cancel", "Cancelar venda"),
    "create_collection": ("collections.manage", "Criar cobrança"),
    "update_collection": ("collections.manage", "Alterar cobrança"),
    "pause_client_collections": ("collections.manage", "Pausar cobranças de um cliente"),
    "resume_client_collections": ("collections.manage", "Retomar cobranças de um cliente"),
    "cancel_collection": ("collections.manage", "Cancelar cobrança"),
}
READS = {
    "find_clients": ("clients.view", "Consultar clientes"),
    "find_products": ("products.view", "Consultar produtos"),
    "find_sales": ("sales.view", "Consultar vendas"),
    "sale_details": ("sales.view", "Consultar parcelas e pagamentos"),
    "list_collections": ("collections.view", "Consultar cobranças"),
    "list_debtors": ("finance.view", "Consultar inadimplentes"),
    "finance_summary": ("finance.view", "Consultar financeiro"),
}
NOT_REVERSIBLE = {"create_sale", "cancel_sale", "cancel_collection"}  # financial history: use the sale screen
CRITICAL = {"archive_client", "deactivate_product", "cancel_sale", "cancel_collection"}

CLIENT_FIELDS = ("name", "phone", "whatsapp", "email", "address", "document", "notes")
PRODUCT_FIELDS = ("name", "code", "category", "description", "cost", "price", "unit", "min_stock", "in_catalog")
RULE_FIELDS = ("start_date", "send_time", "frequency", "custom_days", "max_messages", "tolerance_days")

PARSER_ADDENDUM = """
Ações de cadastros e operações (use exatamente estes nomes e argumentos):
- find_clients {"search": "texto opcional"}            - find_products {"search": "texto opcional"}
- find_sales {"client": opcional, "status": "open|partial|paid|overdue|cancelled" opcional}
- sale_details {"sale_number": int} ou {"client": "nome"}   (parcelas e pagamentos)
- list_collections {"client": opcional}   - list_debtors {}
- finance_summary {"period": "today|week|month|last_month"}  (recebido, pendente, despesas, faturamento, resultado)
- create_client {"name": "...", "phone"?, "whatsapp"?, "email"?, "document"?, "address"?, "notes"?}
- update_client {"client": "nome atual", "changes": {"phone"?, "whatsapp"?, "email"?, "name"?, "address"?, "document"?, "notes"?}}
- archive_client {"client": "nome"}    (excluir cliente = arquivar; o histórico é mantido)
- create_product {"name": "...", "price": número, "cost"?, "code"?, "category"?, "unit"?, "description"?}
- update_product {"product": "nome atual", "changes": {"price"?, "cost"?, "name"?, "category"?, "code"?, "unit"?, "description"?}}
- deactivate_product {"product": "nome"}   (excluir produto = desativar)
- create_sale {"client": "nome", "items": [{"product": "nome", "quantity": número, "unit_price"?: número}],
   "total"?: número (valor total dito pelo usuário), "payment_type": "cash|installments|deferred",
   "installments_count"?: int, "first_due_date"?: "AAAA-MM-DD", "interval_days"?: int, "payment_method"?: "pix|cash|credit_card|debit_card|transfer|boleto|other", "paid_now"?: bool}
   Se o usuário não disser QUAL produto foi vendido, use clarify perguntando o produto. "em N parcelas" = installments.
   "à vista" = cash (paid_now true só se ele disser que já recebeu/pagou). "fiado"/"para pagar depois" = deferred.
- reschedule_installment {"sale_number": int ou "client": nome, "installment": int, "due_date": "AAAA-MM-DD", "reason": "..."}
- cancel_sale {"sale_number": int, "reason": "..."}
- create_collection {"sale_number": int ou "client": nome, "start_date"?: "AAAA-MM-DD", "send_time"?: "HH:MM", "frequency"?: "daily|every_2|every_3|weekly|custom", "custom_days"?, "max_messages"?}
- update_collection {"sale_number": int ou "client": nome, "changes": {"start_date"?, "send_time"?, "frequency"?, "custom_days"?, "max_messages"?}}
- pause_client_collections {"client": "nome"}   - resume_client_collections {"client": "nome"}
- cancel_collection {"sale_number": int ou "client": nome}
Datas relativas ("amanhã", "dia 10") devem virar AAAA-MM-DD usando a data de hoje informada. Valores "R$ 50" = 50."""


# ---- helpers --------------------------------------------------------------------------
def brl(v: float) -> str:
    return "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _need(args: dict, key: str):
    v = args.get(key)
    if v in (None, "", [], {}):
        raise HTTPException(status_code=422, detail=f"Informação faltando: {key}")
    return v


def _num(v, field: str) -> float:
    try:
        n = float(str(v).replace("R$", "").replace(" ", "").replace(".", "").replace(",", ".")) if isinstance(v, str) else float(v)
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail=f"Valor inválido: {field}")
    if n < 0:
        raise HTTPException(status_code=422, detail=f"Valor negativo não permitido: {field}")
    return n


def _date(v, field: str) -> str:
    try:
        return date.fromisoformat(str(v)).isoformat()
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Data inválida: {field} (use AAAA-MM-DD)")


def _validated(model, data: dict):
    try:
        return model(**data)
    except ValidationError as e:
        err = e.errors()[0]
        raise HTTPException(status_code=422, detail=f"Dado inválido em {'.'.join(str(x) for x in err['loc'])}: {err['msg']}")


def _pick(src: dict, fields: tuple) -> dict:
    return {k: src.get(k) for k in fields}


async def _one(coll, ctx: dict, name: str, label: str, extra: dict) -> dict:
    name = str(name).strip()
    found = await coll.find({"company_id": ctx["company_id"], **extra, "name": {"$regex": re.escape(name[:120]), "$options": "i"}}, {"_id": 0}).to_list(10)
    exact = [x for x in found if x["name"].strip().lower() == name.lower()]
    found = exact or found
    if not found:
        raise HTTPException(status_code=404, detail=f"Nenhum {label} encontrado com o nome '{name}'")
    if len(found) > 1:
        raise HTTPException(status_code=409, detail=f"Mais de um {label} encontrado: " + ", ".join(x["name"] for x in found[:5]) + ". Informe o nome completo.")
    return found[0]


async def find_client(ctx: dict, name: str) -> dict:
    return await _one(db.clients, ctx, name, "cliente", {"archived": False})


async def find_product(ctx: dict, name: str) -> dict:
    return await _one(db.products, ctx, name, "produto", {"active": {"$ne": False}})


async def find_sale(ctx: dict, args: dict, statuses: tuple = ("open", "partial")) -> dict:
    cid = ctx["company_id"]
    if args.get("sale_number") not in (None, ""):
        try:
            number = int(str(args["sale_number"]).lstrip("#"))
        except ValueError:
            raise HTTPException(status_code=422, detail="Número de venda inválido")
        s = await db.sales.find_one({"company_id": cid, "number": number}, {"_id": 0})
        if not s:
            raise HTTPException(status_code=404, detail=f"Venda #{number} não encontrada")
        return s
    c = await find_client(ctx, _need(args, "client"))
    sales = await db.sales.find({"company_id": cid, "client_id": c["id"], "status": {"$in": list(statuses)}}, {"_id": 0}).sort("date", -1).to_list(20)
    if not sales:
        raise HTTPException(status_code=404, detail=f"{c['name']} não tem venda em aberto")
    if len(sales) > 1:
        raise HTTPException(status_code=409, detail=f"{c['name']} tem várias vendas em aberto: " + ", ".join(f"#{s['number']}" for s in sales[:8]) + ". Informe o número da venda.")
    return sales[0]


async def _rule_for(ctx: dict, args: dict, statuses: tuple = ("active", "paused")) -> dict:
    sale = await find_sale(ctx, args, ("open", "partial", "paid"))
    r = await db.collection_rules.find_one({"company_id": ctx["company_id"], "sale_id": sale["id"], "status": {"$in": list(statuses)}}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail=f"A venda #{sale['number']} não tem cobrança {'/'.join(statuses)}")
    return r


def _installment_plan(total: float, n: int, first_due: str, interval: int) -> list[dict]:
    base = money(total / n)
    amounts = [base] * (n - 1) + [money(total - base * (n - 1))]
    d0 = date.fromisoformat(first_due)
    return [{"amount": a, "due_date": (d0 + timedelta(days=interval * k)).isoformat()} for k, a in enumerate(amounts)]


# ---- reads (immediate, no changes) ----------------------------------------------------
async def answer(ctx: dict, action: str, args: dict) -> dict:
    from routers.finance import report  # noqa: PLC0415

    cid, today = ctx["company_id"], today_iso()
    if action == "find_clients":
        q = {"company_id": cid, "archived": False}
        if args.get("search"):
            s = re.escape(str(args["search"])[:80])
            q["$or"] = [{f: {"$regex": s, "$options": "i"}} for f in ("name", "phone", "whatsapp", "email", "document")]
        docs = await db.clients.find(q, {"_id": 0}).sort("name", 1).to_list(15)
        items = [f"{c['name']} · {c.get('whatsapp') or c.get('phone') or 'sem telefone'}{' · ' + c['email'] if c.get('email') else ''}" for c in docs]
        return {"confirmado": f"{len(items)} cliente(s) encontrado(s)" if items else "Nenhum cliente encontrado", "items": items}
    if action == "find_products":
        q = {"company_id": cid, "active": {"$ne": False}}
        if args.get("search"):
            s = re.escape(str(args["search"])[:80])
            q["$or"] = [{f: {"$regex": s, "$options": "i"}} for f in ("name", "code", "category")]
        docs = await db.products.find(q, {"_id": 0}).sort("name", 1).to_list(15)
        items = [f"{p['name']} · {brl(p['price'])}/{p.get('unit', 'un')}" + (f" · estoque {p.get('stock_qty', 0):g}" if p.get("track_stock") else "") for p in docs]
        return {"confirmado": f"{len(items)} produto(s) encontrado(s)" if items else "Nenhum produto encontrado", "items": items}
    if action == "find_sales":
        q: dict = {"company_id": cid}
        if args.get("client"):
            q["client_id"] = (await find_client(ctx, args["client"]))["id"]
        st = args.get("status")
        if st == "overdue":
            q["status"] = {"$in": ["open", "partial"]}
            q["installments"] = {"$elemMatch": {"due_date": {"$lt": today}, "remaining": {"$gt": 0.005}}}
        elif st in ("open", "partial", "paid", "cancelled"):
            q["status"] = st
        docs = await db.sales.find(q, {"_id": 0}).sort([("date", -1), ("number", -1)]).to_list(10)
        label = {"open": "em aberto", "partial": "parcial", "paid": "quitada", "cancelled": "cancelada"}
        items = [f"#{s['number']} · {s['date']} · {s['client_name']} · total {brl(s['total'])} · saldo {brl(s['balance'])} · {label.get(s['status'], s['status'])}" for s in docs]
        return {"confirmado": f"{len(items)} venda(s) (mais recentes)" if items else "Nenhuma venda encontrada", "items": items}
    if action == "sale_details":
        s = await find_sale(ctx, args, ("open", "partial", "paid"))
        pays = await db.payments.find({"company_id": cid, "sale_id": s["id"], "status": "confirmed"}, {"_id": 0}).sort("paid_at", 1).to_list(100)
        items = [f"Parcela {i['number']} · vence {i['due_date']} · {brl(i['amount'])} · pago {brl(i['paid'])} · falta {brl(i['remaining'])}"
                 + (" · EM ATRASO" if i["remaining"] > 0.005 and i["due_date"] < today else "") for i in s["installments"]]
        items += [f"Pagamento {p['paid_at']} · {brl(p['amount'])} · {PAYMENT_METHODS.get(p.get('method'), p.get('method'))}" for p in pays]
        return {"confirmado": f"Venda #{s['number']} de {s['client_name']}: total {brl(s['total'])}, pago {brl(s['paid_total'])}, saldo {brl(s['balance'])}", "items": items}
    if action == "list_collections":
        q = {"company_id": cid, "status": {"$in": ["active", "paused"]}}
        if args.get("client"):
            q["client_id"] = (await find_client(ctx, args["client"]))["id"]
        docs = await db.collection_rules.find(q, {"_id": 0}).sort("next_run_date", 1).to_list(20)
        items = [f"#{r['sale_number']} {r['client_name']} · {'ativa' if r['status'] == 'active' else 'pausada'} · próxima {r.get('next_run_date') or '-'} às {r['send_time']} · {r['messages_generated']}/{r['max_messages']} mensagens" for r in docs]
        return {"confirmado": f"{len(items)} cobrança(s) ativa(s) ou pausada(s)" if items else "Nenhuma cobrança ativa ou pausada", "items": items}
    if action == "list_debtors":
        rows = await db.sales.aggregate([
            {"$match": {"company_id": cid, "status": {"$in": ["open", "partial"]}}}, {"$unwind": "$installments"},
            {"$match": {"installments.remaining": {"$gt": 0.005}}},
            {"$group": {"_id": "$client_id", "client": {"$first": "$client_name"}, "balance": {"$sum": "$installments.remaining"},
                        "overdue": {"$sum": {"$cond": [{"$lt": ["$installments.due_date", today]}, "$installments.remaining", 0]}}}},
            {"$match": {"overdue": {"$gt": 0.005}}}, {"$sort": {"overdue": -1}}, {"$limit": 20}]).to_list(20)
        items = [f"{r['client']} · em atraso {brl(r['overdue'])} · saldo total {brl(r['balance'])}" for r in rows]
        return {"confirmado": f"{len(items)} cliente(s) com parcelas em atraso, total {brl(sum(r['overdue'] for r in rows))}" if items else "Nenhum cliente em atraso", "items": items}
    if action == "finance_summary":
        t = date.fromisoformat(today)
        period = args.get("period") or "month"
        if period == "today":
            a, b, label = t, t, "hoje"
        elif period == "week":
            a, b, label = t - timedelta(days=t.weekday()), t, "esta semana"
        elif period == "last_month":
            b = t.replace(day=1) - timedelta(days=1)
            a, label = b.replace(day=1), "mês passado"
        else:
            a, b, label = t.replace(day=1), t, "este mês"
        r = await report(a.isoformat(), b.isoformat(), "day", ctx)
        from routers.sales import dashboard  # noqa: PLC0415
        d = await dashboard(ctx)
        items = [f"Faturamento (vendas): {brl(r['billed'])} em {r['sales_count']} venda(s)", f"Recebido de vendas: {brl(r['received_sales'])}",
                 f"Outras receitas: {brl(r['other_income'])}", f"Despesas pagas: {brl(r['expenses_paid'])} · a pagar: {brl(r['expenses_pending'])}",
                 f"Resultado estimado: {brl(r['estimated_profit'])}", f"Recuperado em cobranças: {brl(r['recovered_total'])}",
                 f"A receber (total em aberto hoje): {brl(d['total_pending'])} · em atraso: {brl(d['total_overdue'])}"]
        return {"confirmado": f"Financeiro de {label} ({a.isoformat()} a {b.isoformat()})", "items": items}
    raise HTTPException(status_code=400, detail="Consulta não suportada")


# ---- plans (read state, no writes) ----------------------------------------------------
async def plan(ctx: dict, action: str, args: dict, p: dict) -> dict:
    cid = ctx["company_id"]
    p["critical"] = action in CRITICAL
    p["reversible"] = action not in NOT_REVERSIBLE
    if action == "create_client":
        body = _validated(ClientIn, {k: args.get(k) for k in CLIENT_FIELDS})
        dup_q = [{"name": {"$regex": f"^{re.escape(body.name.strip())}$", "$options": "i"}}]
        for f in ("phone", "whatsapp", "document"):
            if getattr(body, f):
                dup_q.append({f: getattr(body, f)})
        dup = await db.clients.find_one({"company_id": cid, "$or": dup_q}, {"_id": 0, "name": 1, "archived": 1, "phone": 1, "whatsapp": 1, "document": 1})
        if dup:
            same = "o mesmo nome" if dup["name"].strip().lower() == body.name.strip().lower() else next(
                (lbl for f, lbl in (("whatsapp", "o mesmo WhatsApp"), ("phone", "o mesmo telefone"), ("document", "o mesmo documento")) if getattr(body, f) and dup.get(f) == getattr(body, f)), "os mesmos dados")
            raise HTTPException(status_code=409, detail=f"Já existe o cliente '{dup['name']}'" + (" (arquivado)" if dup.get("archived") else "") + f" com {same}. Nada foi cadastrado.")
        p["before"], p["after"] = {"cliente": body.name, "situacao": "não cadastrado"}, {k: v for k, v in body.model_dump().items() if v}
        p["target"] = {"body": body.model_dump()}
    elif action == "update_client":
        c = await find_client(ctx, _need(args, "client"))
        changes = {k: v for k, v in (_need(args, "changes") or {}).items() if k in CLIENT_FIELDS}
        if not changes:
            raise HTTPException(status_code=422, detail="Diga qual informação do cliente deve mudar")
        body = _validated(ClientIn, {**_pick(c, CLIENT_FIELDS), **changes})
        new = {k: getattr(body, k) for k in changes}
        if all(c.get(k) == v for k, v in new.items()):
            raise HTTPException(status_code=409, detail=f"{c['name']} já tem essas informações")
        p["target"] = {"client_id": c["id"], "client_name": c["name"], "body": body.model_dump()}
        p["before"], p["after"] = {"cliente": c["name"], **{k: c.get(k) for k in new}}, {"cliente": c["name"], **new}
    elif action == "archive_client":
        c = await find_client(ctx, _need(args, "client"))
        open_n = await db.sales.count_documents({"company_id": cid, "client_id": c["id"], "status": {"$in": ["open", "partial"]}})
        p["target"] = {"client_id": c["id"], "client_name": c["name"]}
        p["before"], p["after"] = {"cliente": c["name"], "situacao": "ativo"}, {"cliente": c["name"], "situacao": "arquivado (histórico mantido)"}
        if open_n:
            p["note"] = f"Atenção: {c['name']} tem {open_n} venda(s) em aberto. As dívidas e cobranças continuam registradas."
    elif action == "create_product":
        data = {k: args.get(k) for k in PRODUCT_FIELDS if args.get(k) not in (None, "")}
        data["price"] = _num(_need(args, "price"), "price")
        if "cost" in data:
            data["cost"] = _num(data["cost"], "cost")
        body = _validated(ProductIn, data)
        dup_q = [{"name": {"$regex": f"^{re.escape(body.name.strip())}$", "$options": "i"}}] + ([{"code": body.code}] if body.code else [])
        dup = await db.products.find_one({"company_id": cid, "$or": dup_q}, {"_id": 0, "name": 1})
        if dup:
            raise HTTPException(status_code=409, detail=f"Já existe o produto '{dup['name']}' com esse nome ou código")
        p["before"], p["after"] = {"produto": body.name, "situacao": "não cadastrado"}, {"produto": body.name, "preco": brl(body.price), **({"custo": brl(body.cost)} if body.cost else {}), **({"categoria": body.category} if body.category else {})}
        p["target"] = {"body": body.model_dump()}
    elif action == "update_product":
        pr = await find_product(ctx, _need(args, "product"))
        changes = {k: v for k, v in (_need(args, "changes") or {}).items() if k in PRODUCT_FIELDS}
        for k in ("price", "cost", "min_stock"):
            if k in changes:
                changes[k] = _num(changes[k], k)
        if not changes:
            raise HTTPException(status_code=422, detail="Diga qual informação do produto deve mudar")
        body = _validated(ProductIn, {**{k: v for k, v in pr.items() if k in ProductIn.model_fields}, **changes})
        new = {k: getattr(body, k) for k in changes}
        if all(pr.get(k) == v for k, v in new.items()):
            raise HTTPException(status_code=409, detail=f"{pr['name']} já tem essas informações")
        p["target"] = {"product_id": pr["id"], "product_name": pr["name"], "body": body.model_dump()}
        p["before"], p["after"] = {"produto": pr["name"], **{k: pr.get(k) for k in new}}, {"produto": pr["name"], **new}
    elif action == "deactivate_product":
        pr = await find_product(ctx, _need(args, "product"))
        p["target"] = {"product_id": pr["id"], "product_name": pr["name"]}
        p["before"], p["after"] = {"produto": pr["name"], "situacao": "ativo"}, {"produto": pr["name"], "situacao": "desativado (sai do catálogo e das novas vendas; histórico mantido)"}
    elif action == "create_sale":
        c = await find_client(ctx, _need(args, "client"))
        raw_items = _need(args, "items")
        if not isinstance(raw_items, list):
            raise HTTPException(status_code=422, detail="Informe os produtos da venda")
        items, lines = [], []
        for it in raw_items[:30]:
            if not isinstance(it, dict):
                raise HTTPException(status_code=422, detail="Item de venda inválido")
            pr = await find_product(ctx, _need(it, "product"))
            qty = _num(it.get("quantity") or 1, "quantity")
            if qty <= 0:
                raise HTTPException(status_code=422, detail="Quantidade deve ser maior que zero")
            unit = _num(it["unit_price"], "unit_price") if it.get("unit_price") not in (None, "") else None
            items.append({"pr": pr, "qty": qty, "unit": unit})
        total_said = _num(args["total"], "total") if args.get("total") not in (None, "") else None
        if total_said is not None and len(items) == 1 and items[0]["unit"] is None:
            items[0]["unit"] = money(total_said / items[0]["qty"])  # "venda de R$ 200 de Camisa": price taken from what was said
        for i in items:
            u = i["unit"] if i["unit"] is not None else i["pr"]["price"]
            lines.append(f"{i['qty']:g} × {i['pr']['name']} a {brl(u)} = {brl(money(u * i['qty']))}")
        total = money(sum((i["unit"] if i["unit"] is not None else i["pr"]["price"]) * i["qty"] for i in items))
        if total_said is not None and abs(total_said - total) > 0.01:
            raise HTTPException(status_code=422, detail=f"O total informado ({brl(total_said)}) não bate com os itens ({brl(total)}). Informe o preço de cada item.")
        ptype = args.get("payment_type") or ("installments" if args.get("installments_count") else "cash")
        if ptype not in ("cash", "installments", "deferred"):
            raise HTTPException(status_code=422, detail="Forma de venda inválida")
        method = args.get("payment_method") or "pix"
        if method not in PAYMENT_METHODS:
            raise HTTPException(status_code=422, detail="Forma de pagamento inválida")
        today = date.fromisoformat(today_iso())
        installments = None
        if ptype != "cash":
            n = int(_num(args.get("installments_count") or 1, "installments_count")) if ptype == "installments" else 1
            if not 1 <= n <= 48:
                raise HTTPException(status_code=422, detail="Número de parcelas deve ser entre 1 e 48")
            interval = int(_num(args.get("interval_days") or 30, "interval_days"))
            first = _date(args["first_due_date"], "first_due_date") if args.get("first_due_date") else (today + timedelta(days=interval)).isoformat()
            installments = _installment_plan(total, n, first, max(interval, 1))
        body = _validated(SaleCreate, {"client_id": c["id"], "items": [SaleItemIn(product_id=i["pr"]["id"], quantity=i["qty"], unit_price=i["unit"]) for i in items],
                                       "payment_type": ptype, "payment_method": method, "paid_now": bool(args.get("paid_now")) and ptype == "cash",
                                       "installments": [InstallmentIn(**x) for x in installments] if installments else None})
        p["target"] = {"body": body.model_dump()}
        p["before"] = {"venda": "não registrada", "cliente": c["name"]}
        p["after"] = {"cliente": c["name"], "itens": lines, "total": brl(total),
                      "forma": {"cash": "à vista", "installments": "parcelada", "deferred": "a prazo"}[ptype] + f" ({PAYMENT_METHODS[method]})",
                      **({"parcelas": [f"{k + 1}ª {brl(x['amount'])} vence {x['due_date']}" for k, x in enumerate(installments)]} if installments else {}),
                      **({"pagamento": "registrado agora como recebido"} if body.paid_now else {})}
        p["note"] = "Regras da venda (estoque, limite de desconto do usuário, plano) são verificadas novamente ao confirmar."
    elif action == "reschedule_installment":
        s = await find_sale(ctx, args)
        num = int(_num(_need(args, "installment"), "installment"))
        inst = next((i for i in s["installments"] if i["number"] == num), None)
        if not inst:
            raise HTTPException(status_code=404, detail=f"Parcela {num} não existe na venda #{s['number']}")
        if inst["remaining"] <= 0.005:
            raise HTTPException(status_code=409, detail="Parcela já quitada")
        due = _date(_need(args, "due_date"), "due_date")
        reason = str(args.get("reason") or "Alterado pelo Administrador por IA")[:300]
        p["target"] = {"sale_id": s["id"], "inst_id": inst["id"], "due_date": due, "reason": reason, "old_due": inst["due_date"], "sale_number": s["number"]}
        p["before"], p["after"] = {"venda": s["number"], "parcela": num, "vencimento": inst["due_date"]}, {"venda": s["number"], "parcela": num, "vencimento": due}
    elif action == "cancel_sale":
        s = await find_sale(ctx, args, ("open", "partial", "paid"))
        reason = str(args.get("reason") or "").strip()
        if len(reason) < 3:
            raise HTTPException(status_code=422, detail="Informe o motivo do cancelamento")
        p["target"] = {"sale_id": s["id"], "reason": reason[:300], "sale_number": s["number"]}
        p["before"] = {"venda": s["number"], "cliente": s["client_name"], "total": brl(s["total"]), "pago": brl(s["paid_total"]), "situacao": s["status"]}
        p["after"] = {"venda": s["number"], "situacao": "cancelada", "estoque": "devolvido", "cobrancas": "encerradas"}
        if s["paid_total"] > 0.005:
            p["note"] = f"A venda tem {brl(s['paid_total'])} já pagos. O cancelamento não devolve dinheiro ao cliente; trate o estorno pela tela da venda."
    elif action == "create_collection":
        s = await find_sale(ctx, args)
        start = _date(args["start_date"], "start_date") if args.get("start_date") else today_iso()
        data = {"sale_id": s["id"], "start_date": start, **{k: args[k] for k in ("send_time", "frequency", "custom_days", "max_messages") if args.get(k) not in (None, "")}}
        body = _validated(CollectionRuleIn, data)
        if await db.collection_rules.find_one({"company_id": cid, "sale_id": s["id"], "status": {"$in": ["active", "paused"]}}):
            raise HTTPException(status_code=409, detail=f"A venda #{s['number']} já tem cobrança configurada")
        p["target"] = {"body": body.model_dump(), "sale_number": s["number"]}
        p["before"] = {"venda": s["number"], "cliente": s["client_name"], "cobranca": "nenhuma"}
        p["after"] = {"venda": s["number"], "inicio": body.start_date, "horario": body.send_time, "frequencia": body.frequency, "max_mensagens": body.max_messages}
        p["note"] = "As mensagens entram na fila de envio manual e respeitam bloqueios, horário permitido, domingos e feriados."
    elif action == "update_collection":
        r = await _rule_for(ctx, args)
        changes = {k: v for k, v in (_need(args, "changes") or {}).items() if k in RULE_FIELDS and v not in (None, "")}
        if not changes:
            raise HTTPException(status_code=422, detail="Diga o que deve mudar na cobrança (data, horário, frequência…)")
        body = _validated(CollectionRuleUpdate, changes)
        new = body.model_dump(exclude_none=True)
        p["target"] = {"rule_id": r["id"], "new": new, "sale_number": r["sale_number"]}
        p["before"], p["after"] = {"venda": r["sale_number"], **{k: r.get(k) for k in new}}, {"venda": r["sale_number"], **new}
    elif action in ("pause_client_collections", "resume_client_collections"):
        c = await find_client(ctx, _need(args, "client"))
        src = "active" if action == "pause_client_collections" else "paused"
        rules = await db.collection_rules.find({"company_id": cid, "client_id": c["id"], "status": src}, {"_id": 0}).to_list(200)
        if not rules:
            raise HTTPException(status_code=409, detail=f"{c['name']} não tem cobrança {'ativa' if src == 'active' else 'pausada'}")
        p["target"] = {"rule_ids": [r["id"] for r in rules], "client_name": c["name"]}
        p["before"] = {"cliente": c["name"], "cobrancas": [f"#{r['sale_number']}: {src}" for r in rules]}
        p["after"] = {"cliente": c["name"], "status": "paused" if src == "active" else "active", "quantidade": len(rules)}
        if src == "paused":
            p["note"] = "Cobranças retomadas continuam sujeitas aos bloqueios de comunicação do cliente e ao bloqueio geral."
    elif action == "cancel_collection":
        r = await _rule_for(ctx, args)
        p["target"] = {"rule_id": r["id"], "sale_number": r["sale_number"]}
        p["before"], p["after"] = {"venda": r["sale_number"], "cliente": r["client_name"], "cobranca": r["status"]}, {"venda": r["sale_number"], "cobranca": "cancelada (mensagens na fila expiram)"}
    else:
        raise HTTPException(status_code=400, detail="Ação não suportada")
    return p


# ---- execution through the existing routes --------------------------------------------
async def execute(ctx: dict, p: dict) -> dict:
    from routers import clients, collections, products, sales  # noqa: PLC0415

    a, t = p["action"], p["target"]
    if a == "create_client":
        doc = await clients.create_client(ClientIn(**t["body"]), ctx)
        return {"confirmado": f"Cliente {doc['name']} cadastrado", "target_extra": {"client_id": doc["id"], "client_name": doc["name"]}}
    if a == "update_client":
        doc = await clients.update_client(t["client_id"], ClientIn(**t["body"]), ctx)
        return {"confirmado": f"{doc['name']} atualizado"}
    if a == "archive_client":
        await clients.archive_client(t["client_id"], True, ctx)
        return {"confirmado": f"{t['client_name']} arquivado"}
    if a == "create_product":
        doc = await products.create_product(ProductIn(**t["body"]), ctx)
        return {"confirmado": f"Produto {doc['name']} cadastrado por {brl(doc['price'])}", "target_extra": {"product_id": doc["id"], "product_name": doc["name"]}}
    if a == "update_product":
        doc = await products.update_product(t["product_id"], ProductIn(**t["body"]), ctx)
        return {"confirmado": f"{doc['name']} atualizado (preço {brl(doc['price'])})"}
    if a == "deactivate_product":
        pr = await db.products.find_one({"id": t["product_id"], "company_id": ctx["company_id"]}, {"_id": 0})
        await products.update_product(t["product_id"], ProductIn(**{**{k: v for k, v in pr.items() if k in ProductIn.model_fields}, "active": False}), ctx)
        return {"confirmado": f"{t['product_name']} desativado"}
    if a == "create_sale":
        body = SaleCreate(**{**t["body"], "idempotency_key": f"ai-{p['id']}"})  # a retried confirmation never duplicates the sale
        s = await sales.create_sale(body, ctx)
        return {"confirmado": f"Venda #{s['number']} registrada para {s['client_name']}: {brl(s['total'])}", "target_extra": {"sale_id": s["id"], "sale_number": s["number"]}}
    if a == "reschedule_installment":
        await sales.reschedule(t["sale_id"], t["inst_id"], InstallmentReschedule(due_date=t["due_date"], reason=t["reason"]), ctx)
        return {"confirmado": f"Parcela da venda #{t['sale_number']} agora vence em {t['due_date']}"}
    if a == "cancel_sale":
        await sales.cancel_sale(t["sale_id"], SaleCancel(reason=t["reason"]), ctx)
        s = await db.sales.find_one({"id": t["sale_id"], "company_id": ctx["company_id"]}, {"_id": 0, "status": 1})
        return {"confirmado": f"Venda #{t['sale_number']} agora está {'cancelada' if s and s['status'] == 'cancelled' else s['status']}"}
    if a == "create_collection":
        r = await collections.create_rule(CollectionRuleIn(**t["body"]), ctx)
        return {"confirmado": f"Cobrança criada para a venda #{t['sale_number']} a partir de {r['start_date']} às {r['send_time']}", "target_extra": {"rule_id": r["id"]}}
    if a == "update_collection":
        await collections.update_rule(t["rule_id"], CollectionRuleUpdate(**t["new"]), ctx)
        labels = {"start_date": "início", "send_time": "horário", "frequency": "frequência", "custom_days": "intervalo (dias)", "max_messages": "máx. mensagens", "tolerance_days": "tolerância (dias)"}
        return {"confirmado": f"Cobrança da venda #{t['sale_number']} atualizada: " + ", ".join(f"{labels.get(k, k)} {v}" for k, v in t["new"].items())}
    if a in ("pause_client_collections", "resume_client_collections"):
        status = "paused" if a == "pause_client_collections" else "active"
        for rid in t["rule_ids"]:
            await collections.update_rule(rid, CollectionRuleUpdate(status=status), ctx)
        n = await db.collection_rules.count_documents({"company_id": ctx["company_id"], "id": {"$in": t["rule_ids"]}, "status": status})
        return {"confirmado": f"{t['client_name']}: {n} de {len(t['rule_ids'])} cobrança(s) agora {'pausadas' if status == 'paused' else 'ativas'}"}
    if a == "cancel_collection":
        await collections.update_rule(t["rule_id"], CollectionRuleUpdate(status="cancelled"), ctx)
        return {"confirmado": f"Cobrança da venda #{t['sale_number']} cancelada"}
    raise HTTPException(status_code=400, detail="Ação não suportada")


async def undo(ctx: dict, cmd: dict) -> str:
    from routers import clients, collections, products, sales  # noqa: PLC0415

    a, t, cid = cmd["action"], cmd["target"], ctx["company_id"]
    if a == "create_client":
        await clients.archive_client(t["client_id"], True, ctx)
        return f"Cliente {t['client_name']} arquivado (cadastro desfeito)"
    if a == "update_client":
        cur = await db.clients.find_one({"id": t["client_id"], "company_id": cid}, {"_id": 0})
        prev = {k: v for k, v in cmd["before"].items() if k in CLIENT_FIELDS}
        await clients.update_client(t["client_id"], ClientIn(**{**_pick(cur, CLIENT_FIELDS), **prev}), ctx)
        return f"Dados de {t['client_name']} restaurados"
    if a == "archive_client":
        await clients.archive_client(t["client_id"], False, ctx)
        return f"{t['client_name']} restaurado"
    if a in ("create_product", "deactivate_product", "update_product"):
        cur = await db.products.find_one({"id": t["product_id"], "company_id": cid}, {"_id": 0})
        base = {k: v for k, v in cur.items() if k in ProductIn.model_fields}
        if a == "update_product":
            base.update({k: v for k, v in cmd["before"].items() if k in PRODUCT_FIELDS})
        else:
            base["active"] = a == "deactivate_product"
        await products.update_product(t["product_id"], ProductIn(**base), ctx)
        return {"create_product": f"Produto {t['product_name']} desativado (cadastro desfeito)", "deactivate_product": f"{t['product_name']} reativado",
                "update_product": f"{t['product_name']} restaurado"}[a]
    if a == "reschedule_installment":
        await sales.reschedule(t["sale_id"], t["inst_id"], InstallmentReschedule(due_date=t["old_due"], reason="Desfazer comando da IA"), ctx)
        return f"Vencimento voltou para {t['old_due']}"
    if a == "create_collection":
        await collections.update_rule(t["rule_id"], CollectionRuleUpdate(status="cancelled"), ctx)
        return "Cobrança criada foi cancelada"
    if a == "update_collection":
        prev = {k: v for k, v in cmd["before"].items() if k in RULE_FIELDS and v is not None}
        await collections.update_rule(t["rule_id"], CollectionRuleUpdate(**prev), ctx)
        return "Configuração anterior da cobrança restaurada"
    if a in ("pause_client_collections", "resume_client_collections"):
        frm, to = ("paused", "active") if a == "pause_client_collections" else ("active", "paused")
        ids = [r["id"] for r in await db.collection_rules.find({"id": {"$in": t["rule_ids"]}, "company_id": cid, "status": frm}, {"id": 1}).to_list(500)]
        for rid in ids:
            await collections.update_rule(rid, CollectionRuleUpdate(status=to), ctx)
        return f"{len(ids)} cobrança(s) voltaram para '{to}'"
    raise HTTPException(status_code=400, detail="Ação não reversível")
