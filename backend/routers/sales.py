"""Sales/orders with installments, partial payments per installment, cancellation,
corrections and dashboard KPIs. Each sale's balance is independent: a payment only
ever touches the installment (and sale) it was registered against."""

from datetime import date, timedelta
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.audit import audit
from lib.catalog import PAYMENT_METHODS
from lib.collections import stop_rules_for_sale
from lib.dates import today_iso
from lib.db import db
from lib.tenancy import enforce_limit, module_enabled, require_perm
from lib.util import money, new_id, now_iso
from models.schemas import InstallmentReschedule, PaymentIn, PaymentReverse, SaleCancel, SaleCreate
from routers.products import record_movement

router = APIRouter()
EPS = 0.005


def _valid_date(value: str, field: str) -> str:
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Data inválida em {field}")


def _inst_status(i: dict, today: str) -> str:
    if i["remaining"] <= EPS:
        return "paid"
    if i["due_date"] < today:
        return "overdue"
    return "partial" if i["paid"] > EPS else "pending"


def present_sale(s: dict, today: str | None = None) -> dict:
    today = today or today_iso()
    insts = [{**i, "status": _inst_status(i, today)} for i in s.get("installments", [])]
    status = s["status"]
    overdue = status not in ("cancelled", "paid") and any(i["status"] == "overdue" for i in insts)
    return {**s, "installments": insts, "is_overdue": overdue,
            "display_status": "overdue" if overdue else status,
            "paid_count": sum(1 for i in insts if i["status"] == "paid")}


def _sale_status(paid_total: float, total: float) -> str:
    if paid_total >= total - EPS:
        return "paid"
    return "partial" if paid_total > EPS else "open"


async def _get(ctx: dict, sale_id: str) -> dict:
    doc = await db.sales.find_one({"id": sale_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Venda não encontrada")
    return doc


async def _next_number(company_id: str) -> int:
    doc = await db.counters.find_one_and_update({"_id": f"sale:{company_id}"}, {"$inc": {"seq": 1}},
                                                upsert=True, return_document=ReturnDocument.AFTER)
    return doc["seq"]


@router.get("/sales")
async def list_sales(status: str | None = None, client_id: str | None = None, q: str | None = None,
                     date_from: str | None = None, date_to: str | None = None,
                     limit: int = Query(default=300, le=2000), ctx: dict = Depends(require_perm("sales.view"))):
    today = today_iso()
    query: dict = {"company_id": ctx["company_id"]}
    if client_id:
        query["client_id"] = client_id
    if status == "overdue":
        query["status"] = {"$in": ["open", "partial"]}
        query["installments"] = {"$elemMatch": {"due_date": {"$lt": today}, "remaining": {"$gt": EPS}}}
    elif status:
        query["status"] = status
    if date_from or date_to:
        query["date"] = {**({"$gte": date_from} if date_from else {}), **({"$lte": date_to} if date_to else {})}
    if q:
        if q.strip().lstrip("#").isdigit():
            query["number"] = int(q.strip().lstrip("#"))
        else:
            query["client_name"] = {"$regex": re.escape(q.strip()[:100]), "$options": "i"}
    docs = await db.sales.find(query, {"_id": 0}).sort("created_at", -1).to_list(limit)
    return [present_sale(d, today) for d in docs]


@router.post("/sales")
async def create_sale(body: SaleCreate, ctx: dict = Depends(require_perm("sales.create"))):
    cid = ctx["company_id"]
    if body.idempotency_key:
        dup = await db.sales.find_one({"company_id": cid, "idempotency_key": body.idempotency_key}, {"_id": 0})
        if dup:
            return present_sale(dup)
    if body.payment_method not in PAYMENT_METHODS:
        raise HTTPException(status_code=422, detail="Forma de pagamento inválida")
    client = await db.clients.find_one({"id": body.client_id, "company_id": cid}, {"_id": 0})
    if not client:
        raise HTTPException(status_code=404, detail="Cliente não encontrado")
    if client.get("archived"):
        raise HTTPException(status_code=400, detail="Cliente arquivado: restaure antes de vender")
    month_start = today_iso()[:8] + "01"
    await enforce_limit(ctx, "sales_month", await db.sales.count_documents({"company_id": cid, "date": {"$gte": month_start}}))

    ids = list({i.product_id for i in body.items})
    products = {p["id"]: p for p in await db.products.find({"company_id": cid, "id": {"$in": ids}}, {"_id": 0}).to_list(None)}
    items = []
    for it in body.items:
        p = products.get(it.product_id)
        if not p:
            raise HTTPException(status_code=404, detail="Produto não encontrado")
        if not p.get("active", True):
            raise HTTPException(status_code=400, detail=f"Produto inativo: {p['name']}")
        unit_price = money(it.unit_price if it.unit_price is not None else p["price"])
        items.append({"product_id": p["id"], "name": p["name"], "code": p.get("code"), "unit": p.get("unit", "un"),
                      "quantity": it.quantity, "unit_price": unit_price, "unit_cost": p.get("cost", 0),
                      "total": money(unit_price * it.quantity)})
    subtotal = money(sum(i["total"] for i in items))
    discount = money(body.discount)
    if discount > subtotal:
        raise HTTPException(status_code=422, detail="Desconto maior que o subtotal")
    limit_pct = ctx["member"].get("discount_limit_pct")
    if limit_pct is not None:
        # A unit price below the catalog price is also a discount and counts against the limit.
        list_total = money(sum(products[i["product_id"]]["price"] * i["quantity"] for i in items))
        effective = money(discount + max(0.0, list_total - subtotal))
        if list_total and effective / list_total * 100 > limit_pct + 1e-9:
            raise HTTPException(status_code=403, detail=f"Desconto (incluindo redução de preço) acima do seu limite autorizado ({limit_pct}%)")
    total = money(subtotal - discount)
    sale_date = _valid_date(body.date, "date") if body.date else today_iso()
    branch = None
    if body.branch_id:
        branch = await db.branches.find_one({"id": body.branch_id, "company_id": cid, "active": True}, {"_id": 0})
        if not branch or not module_enabled(ctx["company"], "branches"):
            raise HTTPException(status_code=404, detail="Filial/departamento não encontrado ou inativo")
    settings = ctx["company"].get("settings") or {}
    deduct = module_enabled(ctx["company"], "stock") and settings.get("stock_auto_deduct", True)
    stock_branch = branch["id"] if branch and branch["kind"] == "branch" else None
    if deduct and not settings.get("allow_negative_stock", True):
        need: dict[str, float] = {}
        for it in items:
            if products[it["product_id"]].get("track_stock"):
                need[it["product_id"]] = need.get(it["product_id"], 0) + it["quantity"]
        for pid, qty in need.items():
            p = products[pid]
            available = (p.get("stock_by_branch") or {}).get(stock_branch, 0) if stock_branch else p.get("stock_qty", 0)
            if qty > available + EPS:
                raise HTTPException(status_code=409, detail=f"Estoque insuficiente de {p['name']} (disponível: {available:g})")

    if body.payment_type == "cash":
        plan = [{"amount": total, "due_date": sale_date}]
    else:
        if not body.installments:
            raise HTTPException(status_code=422, detail="Informe as parcelas e vencimentos")
        plan = [{"amount": money(i.amount), "due_date": _valid_date(i.due_date, "installments")} for i in body.installments]
        if abs(sum(i["amount"] for i in plan) - total) > 0.01:
            raise HTTPException(status_code=422, detail="A soma das parcelas deve ser igual ao total da venda")
    installments = [{"id": new_id(), "number": n + 1, "amount": i["amount"], "due_date": i["due_date"],
                     "paid": 0.0, "remaining": i["amount"]} for n, i in enumerate(plan)]
    installments.sort(key=lambda i: i["due_date"])
    for n, i in enumerate(installments):
        i["number"] = n + 1

    sale = {
        "id": new_id(), "number": await _next_number(cid), "company_id": cid,
        "client_id": client["id"], "client_name": client["name"], "date": sale_date, "items": items,
        "subtotal": subtotal, "discount": discount, "total": total,
        "cost_total": money(sum(i["unit_cost"] * i["quantity"] for i in items)),
        "payment_method": body.payment_method, "payment_type": body.payment_type,
        "installments": installments, "paid_total": 0.0, "balance": total, "status": "paid" if total <= EPS else "open",
        "comm_mode": body.comm_mode, "notes": body.notes,
        "branch_id": branch["id"] if branch else None, "branch_name": branch["name"] if branch else None, "seller_id": ctx["user"]["user_id"],
        "seller_name": ctx["user"].get("name") or ctx["user"].get("email"),
        "created_at": now_iso(),
    }
    if body.idempotency_key:
        sale["idempotency_key"] = body.idempotency_key
    try:
        await db.sales.insert_one(dict(sale))
    except DuplicateKeyError:
        dup = await db.sales.find_one({"company_id": cid, "idempotency_key": body.idempotency_key}, {"_id": 0})
        return present_sale(dup)
    await audit(ctx, "sale.created", "sale", sale["id"], after={"number": sale["number"], "total": total,
                "installments": len(installments), "payment_type": body.payment_type},
                summary=f"Venda #{sale['number']} para {client['name']} — R$ {total:.2f}")

    if deduct:
        for it in items:
            p = products[it["product_id"]]
            if p.get("track_stock"):
                await record_movement(ctx, p, -it["quantity"], "sale", f"Venda #{sale['number']}", sale["id"], stock_branch)

    if body.payment_type == "cash" and body.paid_now and total > EPS:
        await _apply_payment(ctx, sale, PaymentIn(installment_id=installments[0]["id"], amount=total,
                                                  method=body.payment_method, paid_at=sale_date))
    return present_sale(await _get(ctx, sale["id"]))


@router.get("/sales/{sale_id}")
async def get_sale(sale_id: str, ctx: dict = Depends(require_perm("sales.view"))):
    sale = await _get(ctx, sale_id)
    payments = await db.payments.find({"company_id": ctx["company_id"], "sale_id": sale_id}, {"_id": 0}) \
        .sort("created_at", -1).to_list(1000)
    history = await db.audit_logs.find({"company_id": ctx["company_id"], "entity": "sale", "entity_id": sale_id}, {"_id": 0}) \
        .sort("created_at", -1).to_list(200) if "audit.view" in ctx["perms"] else []
    return {**present_sale(sale), "payments": payments, "history": history}


async def _refresh_status(cid: str, sale_id: str) -> dict:
    # Optimistic write: only commit totals computed from the exact installments we read, so a
    # concurrent payment's $inc can never be overwritten by a stale snapshot.
    for _ in range(10):
        sale = await db.sales.find_one({"id": sale_id, "company_id": cid}, {"_id": 0})
        insts = [{**i, "paid": money(i["paid"]), "remaining": money(max(i["remaining"], 0))} for i in sale["installments"]]
        paid_total = money(sum(i["paid"] for i in insts))
        balance = money(sum(i["remaining"] for i in insts))
        status = sale["status"] if sale["status"] == "cancelled" else _sale_status(paid_total, sale["total"])
        res = await db.sales.update_one({"id": sale_id, "company_id": cid, "installments": sale["installments"], "status": sale["status"]},
                                        {"$set": {"installments": insts, "paid_total": paid_total, "balance": balance, "status": status}})
        if res.matched_count:
            break
    return {**sale, "installments": insts, "paid_total": paid_total, "balance": balance, "status": status}


async def _apply_payment(ctx: dict, sale: dict, body: PaymentIn) -> dict:
    cid = ctx["company_id"]
    amount = money(body.amount)
    res = await db.sales.update_one(
        {"id": sale["id"], "company_id": cid, "status": {"$ne": "cancelled"},
         "installments": {"$elemMatch": {"id": body.installment_id, "remaining": {"$gte": amount - EPS}}}},
        {"$inc": {"installments.$.paid": amount, "installments.$.remaining": -amount}},
    )
    if res.modified_count == 0:
        raise HTTPException(status_code=409, detail="Valor maior que o saldo da parcela, parcela inexistente ou venda cancelada")
    inst = next(i for i in sale["installments"] if i["id"] == body.installment_id)
    payment = {"id": new_id(), "company_id": cid, "sale_id": sale["id"], "sale_number": sale["number"],
               "installment_id": body.installment_id, "installment_number": inst["number"],
               "client_id": sale["client_id"], "client_name": sale["client_name"], "amount": amount,
               "method": body.method, "paid_at": _valid_date(body.paid_at, "paid_at") if body.paid_at else today_iso(),
               "notes": body.notes, "status": "confirmed", "source": "manual",
               "registered_by": ctx["user"]["user_id"],
               "registered_by_name": ctx["user"].get("name") or ctx["user"].get("email"), "created_at": now_iso()}
    if body.idempotency_key:
        payment["idempotency_key"] = body.idempotency_key
    await db.payments.insert_one(dict(payment))
    updated = await _refresh_status(cid, sale["id"])
    if updated["status"] == "paid":
        await stop_rules_for_sale(cid, sale["id"], "completed", "Dívida quitada")
    await audit(ctx, "payment.registered", "sale", sale["id"],
                after={"payment_id": payment["id"], "amount": amount, "installment": inst["number"], "method": body.method},
                summary=f"Pagamento de R$ {amount:.2f} na parcela {inst['number']} da venda #{sale['number']}")
    return {"payment": payment, "sale": present_sale(updated)}


@router.post("/sales/{sale_id}/payments")
async def register_payment(sale_id: str, body: PaymentIn, ctx: dict = Depends(require_perm("payments.register"))):
    if body.method not in PAYMENT_METHODS:
        raise HTTPException(status_code=422, detail="Forma de pagamento inválida")
    if body.idempotency_key:
        dup = await db.payments.find_one({"company_id": ctx["company_id"], "idempotency_key": body.idempotency_key}, {"_id": 0})
        if dup:
            return {"payment": dup, "sale": present_sale(await _get(ctx, sale_id)), "duplicate": True}
    sale = await _get(ctx, sale_id)
    return await _apply_payment(ctx, sale, body)


@router.post("/payments/{payment_id}/reverse")
async def reverse_payment(payment_id: str, body: PaymentReverse, ctx: dict = Depends(require_perm("payments.reverse"))):
    cid = ctx["company_id"]
    pay = await db.payments.find_one_and_update(
        {"id": payment_id, "company_id": cid, "status": "confirmed"},
        {"$set": {"status": "reversed", "reversed_at": now_iso(), "reverse_reason": body.reason,
                  "reversed_by": ctx["user"]["user_id"]}},
        projection={"_id": 0}, return_document=ReturnDocument.AFTER,
    )
    if not pay:
        raise HTTPException(status_code=404, detail="Pagamento não encontrado ou já estornado")
    await db.sales.update_one({"id": pay["sale_id"], "company_id": cid, "installments.id": pay["installment_id"]},
                              {"$inc": {"installments.$.paid": -pay["amount"], "installments.$.remaining": pay["amount"]}})
    sale = await _refresh_status(cid, pay["sale_id"])
    await audit(ctx, "payment.reversed", "sale", pay["sale_id"], before={"payment_id": payment_id, "amount": pay["amount"]},
                after={"status": "reversed", "reason": body.reason},
                summary=f"Estorno de R$ {pay['amount']:.2f} da venda #{pay['sale_number']}: {body.reason}")
    return {"payment": pay, "sale": present_sale(sale)}


@router.post("/sales/{sale_id}/cancel")
async def cancel_sale(sale_id: str, body: SaleCancel, ctx: dict = Depends(require_perm("sales.cancel"))):
    cid = ctx["company_id"]
    sale = await db.sales.find_one_and_update(
        {"id": sale_id, "company_id": cid, "status": {"$ne": "cancelled"}},
        {"$set": {"status": "cancelled", "cancelled_at": now_iso(), "cancel_reason": body.reason,
                  "cancelled_by": ctx["user"]["user_id"]}},
        projection={"_id": 0}, return_document=ReturnDocument.BEFORE,
    )
    if not sale:
        raise HTTPException(status_code=404, detail="Venda não encontrada ou já cancelada")
    await audit(ctx, "sale.cancelled", "sale", sale_id, before={"status": sale["status"], "balance": sale["balance"]},
                after={"status": "cancelled", "reason": body.reason},
                summary=f"Venda #{sale['number']} cancelada: {body.reason}")
    await stop_rules_for_sale(cid, sale_id, "cancelled", "Venda cancelada")
    moved = await db.stock_movements.find({"company_id": cid, "ref": sale_id, "type": "sale"}, {"_id": 0}).to_list(None)
    for mv in moved:
        p = await db.products.find_one({"id": mv["product_id"], "company_id": cid}, {"_id": 0})
        if p:
            await record_movement(ctx, p, -mv["quantity"], "sale_cancel", f"Cancelamento da venda #{sale['number']}", sale_id, mv.get("branch_id"))
    return present_sale(await _get(ctx, sale_id))


@router.patch("/sales/{sale_id}/installments/{inst_id}")
async def reschedule(sale_id: str, inst_id: str, body: InstallmentReschedule, ctx: dict = Depends(require_perm("sales.edit"))):
    sale = await _get(ctx, sale_id)
    if sale["status"] == "cancelled":
        raise HTTPException(status_code=400, detail="Venda cancelada")
    inst = next((i for i in sale["installments"] if i["id"] == inst_id), None)
    if not inst:
        raise HTTPException(status_code=404, detail="Parcela não encontrada")
    new_date = _valid_date(body.due_date, "due_date")
    await db.sales.update_one({"id": sale_id, "company_id": ctx["company_id"], "installments.id": inst_id},
                              {"$set": {"installments.$.due_date": new_date}})
    await audit(ctx, "sale.installment_rescheduled", "sale", sale_id, before={"installment": inst["number"], "due_date": inst["due_date"]},
                after={"due_date": new_date, "reason": body.reason},
                summary=f"Parcela {inst['number']} da venda #{sale['number']}: vencimento {inst['due_date']} → {new_date}")
    return present_sale(await _get(ctx, sale_id))


@router.get("/payments")
async def list_payments(ctx: dict = Depends(require_perm("sales.view")), limit: int = Query(default=200, le=2000)):
    return await db.payments.find({"company_id": ctx["company_id"]}, {"_id": 0}).sort("created_at", -1).to_list(limit)


@router.get("/dashboard")
async def dashboard(ctx: dict = Depends(require_perm("dashboard.view"))):
    cid = ctx["company_id"]
    today = today_iso()
    month_start = today[:8] + "01"
    in30 = (date.fromisoformat(today) + timedelta(days=30)).isoformat()
    live = {"company_id": cid, "status": {"$ne": "cancelled"}}

    async def one(pipeline: list, coll=db.sales) -> dict:
        rows = await coll.aggregate(pipeline).to_list(1)
        return rows[0] if rows else {}

    sold = await one([{"$match": live}, {"$group": {"_id": None, "total": {"$sum": "$total"}, "balance": {"$sum": "$balance"},
                                                    "cost": {"$sum": "$cost_total"}, "count": {"$sum": 1}}}])
    sold_month = await one([{"$match": {**live, "date": {"$gte": month_start}}},
                            {"$group": {"_id": None, "total": {"$sum": "$total"}, "cost": {"$sum": "$cost_total"}, "count": {"$sum": 1}}}])
    received = await one([{"$match": {"company_id": cid, "status": "confirmed"}}, {"$group": {"_id": None, "t": {"$sum": "$amount"}}}], db.payments)
    received_month = await one([{"$match": {"company_id": cid, "status": "confirmed", "paid_at": {"$gte": month_start}}},
                                {"$group": {"_id": None, "t": {"$sum": "$amount"}}}], db.payments)
    inst_pipe = [{"$match": live}, {"$unwind": "$installments"}, {"$match": {"installments.remaining": {"$gt": EPS}}}]
    overdue = await one(inst_pipe + [{"$match": {"installments.due_date": {"$lt": today}}},
                                     {"$group": {"_id": None, "t": {"$sum": "$installments.remaining"}, "n": {"$sum": 1}}}])
    forecast = await one(inst_pipe + [{"$match": {"installments.due_date": {"$gte": today, "$lte": in30}}},
                                      {"$group": {"_id": None, "t": {"$sum": "$installments.remaining"}, "n": {"$sum": 1}}}])
    upcoming = await db.sales.aggregate(inst_pipe + [
        {"$match": {"installments.due_date": {"$lte": in30}}}, {"$sort": {"installments.due_date": 1}}, {"$limit": 8},
        {"$project": {"_id": 0, "sale_id": "$id", "number": 1, "client_name": 1, "installment_number": "$installments.number",
                      "due_date": "$installments.due_date", "remaining": "$installments.remaining"}},
    ]).to_list(8)
    recent = await db.sales.find({"company_id": cid}, {"_id": 0}).sort("created_at", -1).to_list(6)
    low_stock = await db.products.count_documents({"company_id": cid, "track_stock": True, "active": True,
                                                   "$expr": {"$lte": ["$stock_qty", "$min_stock"]}})
    counts = {"clients": await db.clients.count_documents({"company_id": cid, "archived": False}),
              "products": await db.products.count_documents({"company_id": cid, "active": True})}
    r = lambda v: round(v or 0, 2)  # noqa: E731
    return {
        "today": today,
        "total_sold": r(sold.get("total")), "sales_count": sold.get("count", 0),
        "total_received": r(received.get("t")), "total_pending": r(sold.get("balance")),
        "total_overdue": r(overdue.get("t")), "overdue_installments": overdue.get("n", 0),
        "forecast_30d": r(forecast.get("t")), "forecast_installments": forecast.get("n", 0),
        "sold_month": r(sold_month.get("total")), "received_month": r(received_month.get("t")),
        "estimated_profit_month": r((sold_month.get("total") or 0) - (sold_month.get("cost") or 0)),
        "upcoming": [{**u, "overdue": u["due_date"] < today} for u in upcoming],
        "recent_sales": [present_sale(s, today) for s in recent],
        "low_stock": low_stock, "counts": counts,
    }
