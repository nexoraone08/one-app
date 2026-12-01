"""Finance: manual expense/income entries, receivables (sale installments), cash flow and
period reports. Billing (faturamento), receipts (recebimento) and profit are kept apart."""

from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.audit import audit
from lib.catalog import EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS
from lib.dates import today_iso
from lib.db import db
from lib.tenancy import require_perm
from lib.util import money, new_id, now_iso
from models.schemas import FinanceEntryIn, FinanceEntryPay, SaleCancel

router = APIRouter(prefix="/finance")
EPS = 0.005


def _d(value: str, field: str) -> str:
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Data inválida em {field}")


def _present(e: dict, today: str) -> dict:
    overdue = e["status"] == "pending" and e["due_date"] < today
    return {**e, "display_status": "overdue" if overdue else e["status"]}


@router.get("/categories")
async def categories(ctx: dict = Depends(require_perm("finance.view"))):
    return {"expense": EXPENSE_CATEGORIES, "income": INCOME_CATEGORIES}


@router.get("/entries")
async def list_entries(type: str | None = None, status: str | None = None, date_from: str | None = None,
                       date_to: str | None = None, ctx: dict = Depends(require_perm("finance.view"))):
    today = today_iso()
    q: dict = {"company_id": ctx["company_id"]}
    if type:
        q["type"] = type
    if status == "overdue":
        q.update(status="pending", due_date={"$lt": today})
    elif status:
        q["status"] = status
    if date_from or date_to:
        rng = {**({"$gte": date_from} if date_from else {}), **({"$lte": date_to} if date_to else {})}
        q["due_date"] = {**q.get("due_date", {}), **rng}
    docs = await db.finance_entries.find(q, {"_id": 0}).sort("due_date", -1).to_list(3000)
    return [_present(d, today) for d in docs]


@router.post("/entries")
async def create_entry(body: FinanceEntryIn, ctx: dict = Depends(require_perm("finance.manage"))):
    if body.method not in PAYMENT_METHODS:
        raise HTTPException(status_code=422, detail="Forma de pagamento inválida")
    doc = {"id": new_id(), "company_id": ctx["company_id"], "type": body.type, "description": body.description,
           "category": body.category, "amount": money(body.amount), "due_date": _d(body.due_date, "due_date"),
           "status": "paid" if body.paid else "pending",
           "paid_at": (_d(body.paid_at, "paid_at") if body.paid_at else today_iso()) if body.paid else None,
           "method": body.method, "notes": body.notes, "created_by": ctx["user"]["user_id"], "created_at": now_iso()}
    await db.finance_entries.insert_one(dict(doc))
    label = "Despesa" if body.type == "expense" else "Receita"
    await audit(ctx, f"finance.{body.type}_created", "finance", doc["id"], after={k: doc[k] for k in ("amount", "due_date", "status", "category")},
                summary=f"{label} lançada: {body.description} — R$ {doc['amount']:.2f}")
    return _present(doc, today_iso())


@router.put("/entries/{entry_id}")
async def update_entry(entry_id: str, body: FinanceEntryIn, ctx: dict = Depends(require_perm("finance.manage"))):
    before = await db.finance_entries.find_one({"id": entry_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not before or before["status"] == "cancelled":
        raise HTTPException(status_code=404, detail="Lançamento não encontrado")
    changes = {"description": body.description, "category": body.category, "amount": money(body.amount),
               "due_date": _d(body.due_date, "due_date"), "method": body.method, "notes": body.notes}
    await db.finance_entries.update_one({"id": entry_id, "company_id": ctx["company_id"]}, {"$set": changes})
    await audit(ctx, "finance.entry_updated", "finance", entry_id, before={k: before.get(k) for k in changes}, after=changes,
                summary=f"Lançamento corrigido: {body.description}")
    return _present({**before, **changes}, today_iso())


@router.post("/entries/{entry_id}/pay")
async def pay_entry(entry_id: str, body: FinanceEntryPay, ctx: dict = Depends(require_perm("finance.manage"))):
    paid_at = _d(body.paid_at, "paid_at") if body.paid_at else today_iso()
    res = await db.finance_entries.update_one({"id": entry_id, "company_id": ctx["company_id"], "status": "pending"},
                                              {"$set": {"status": "paid", "paid_at": paid_at, "method": body.method}})
    if not res.modified_count:
        raise HTTPException(status_code=409, detail="Lançamento não está pendente")
    await audit(ctx, "finance.entry_paid", "finance", entry_id, before={"status": "pending"}, after={"status": "paid", "paid_at": paid_at},
                summary="Lançamento baixado como pago/recebido")
    return {"ok": True}


@router.post("/entries/{entry_id}/cancel")
async def cancel_entry(entry_id: str, body: SaleCancel, ctx: dict = Depends(require_perm("finance.manage"))):
    entry = await db.finance_entries.find_one_and_update(
        {"id": entry_id, "company_id": ctx["company_id"], "status": {"$ne": "cancelled"}},
        {"$set": {"status": "cancelled", "cancel_reason": body.reason, "cancelled_at": now_iso()}}, projection={"_id": 0})
    if not entry:
        raise HTTPException(status_code=404, detail="Lançamento não encontrado")
    await audit(ctx, "finance.entry_cancelled", "finance", entry_id, before={"status": entry["status"]},
                after={"status": "cancelled", "reason": body.reason}, summary=f"Lançamento cancelado: {entry['description']}")
    return {"ok": True}


@router.get("/receivables")
async def receivables(status: str = Query(default="open", pattern="^(open|overdue|upcoming|received)$"),
                      ctx: dict = Depends(require_perm("finance.view"))):
    """Contas a receber/pendentes/vencidas (installments) or recebidas (payments)."""
    cid, today = ctx["company_id"], today_iso()
    if status == "received":
        return await db.payments.find({"company_id": cid, "status": "confirmed"}, {"_id": 0}).sort("paid_at", -1).to_list(2000)
    match: dict = {"installments.remaining": {"$gt": EPS}}
    if status == "overdue":
        match["installments.due_date"] = {"$lt": today}
    elif status == "upcoming":
        match["installments.due_date"] = {"$gte": today}
    rows = await db.sales.aggregate([
        {"$match": {"company_id": cid, "status": {"$in": ["open", "partial"]}}}, {"$unwind": "$installments"}, {"$match": match},
        {"$sort": {"installments.due_date": 1}}, {"$limit": 2000},
        {"$project": {"_id": 0, "sale_id": "$id", "number": 1, "client_id": 1, "client_name": 1,
                      "installment_id": "$installments.id", "installment_number": "$installments.number",
                      "due_date": "$installments.due_date",
                      "amount": "$installments.amount", "paid": "$installments.paid", "remaining": "$installments.remaining"}},
    ]).to_list(2000)
    return [{**r, "overdue": r["due_date"] < today} for r in rows]


@router.get("/report")
async def report(date_from: str, date_to: str, group: str = Query(default="day", pattern="^(day|month)$"),
                 ctx: dict = Depends(require_perm("finance.view"))):
    cid = ctx["company_id"]
    a, b = _d(date_from, "date_from"), _d(date_to, "date_to")
    if a > b:
        raise HTTPException(status_code=422, detail="Período inválido")
    key = (lambda d: d[:7]) if group == "month" else (lambda d: d)
    sales = await db.sales.find({"company_id": cid, "status": {"$ne": "cancelled"}, "date": {"$gte": a, "$lte": b}}, {"_id": 0}).to_list(20000)
    pays = await db.payments.find({"company_id": cid, "status": "confirmed", "paid_at": {"$gte": a, "$lte": b}}, {"_id": 0}).to_list(50000)
    entries = await db.finance_entries.find({"company_id": cid, "status": {"$ne": "cancelled"},
                                             "$or": [{"paid_at": {"$gte": a, "$lte": b}}, {"due_date": {"$gte": a, "$lte": b}}]}, {"_id": 0}).to_list(20000)

    series: dict[str, dict] = defaultdict(lambda: {"inflow": 0.0, "outflow": 0.0, "billed": 0.0})
    for s in sales:
        series[key(s["date"])]["billed"] += s["total"]
    for p in pays:
        series[key(p["paid_at"])]["inflow"] += p["amount"]
    paid_income = paid_expense = pending_expense = 0.0
    by_cat: dict[str, float] = defaultdict(float)
    for e in entries:
        if e["status"] == "paid" and e.get("paid_at") and a <= e["paid_at"] <= b:
            k = series[key(e["paid_at"])]
            if e["type"] == "income":
                paid_income += e["amount"]; k["inflow"] += e["amount"]
            else:
                paid_expense += e["amount"]; k["outflow"] += e["amount"]
        if e["type"] == "expense" and a <= e["due_date"] <= b:
            by_cat[e["category"]] += e["amount"]
            if e["status"] == "pending":
                pending_expense += e["amount"]

    # Fill every bucket in the range so the chart has no gaps.
    points, cursor, end = [], date.fromisoformat(a), date.fromisoformat(b)
    seen, running = set(), 0.0
    while cursor <= end:
        k = key(cursor.isoformat())
        if k not in seen:
            seen.add(k)
            v = series.get(k, {"inflow": 0.0, "outflow": 0.0, "billed": 0.0})
            running += v["inflow"] - v["outflow"]
            points.append({"period": k, "inflow": money(v["inflow"]), "outflow": money(v["outflow"]),
                           "billed": money(v["billed"]), "net": money(v["inflow"] - v["outflow"]), "balance": money(running)})
        cursor += timedelta(days=1)

    by_client: dict[str, dict] = defaultdict(lambda: {"name": "", "total": 0.0, "count": 0})
    by_product: dict[str, dict] = defaultdict(lambda: {"name": "", "quantity": 0.0, "total": 0.0})
    by_seller: dict[str, dict] = defaultdict(lambda: {"name": "", "total": 0.0, "count": 0})
    for s in sales:
        c = by_client[s["client_id"]]; c["name"] = s["client_name"]; c["total"] += s["total"]; c["count"] += 1
        v = by_seller[s.get("seller_id") or "-"]; v["name"] = s.get("seller_name") or "—"; v["total"] += s["total"]; v["count"] += 1
        for it in s["items"]:
            p = by_product[it["product_id"]]; p["name"] = it["name"]; p["quantity"] += it["quantity"]; p["total"] += it["total"]
    top = lambda d, f: sorted(({**x, f: money(x[f])} for x in d.values()), key=lambda x: -x[f])[:10]  # noqa: E731

    # Recovered: payments received on/after the first collection message sent for that sale.
    first_sent: dict[str, str] = {}
    for m in await db.collection_messages.find({"company_id": cid, "status": "sent_manual"}, {"_id": 0, "sale_id": 1, "run_date": 1, "sent_date": 1}).to_list(50000):
        sent = m.get("sent_date") or m["run_date"]  # actual day it was sent (older records: scheduled day)
        if m["sale_id"] not in first_sent or sent < first_sent[m["sale_id"]]:
            first_sent[m["sale_id"]] = sent
    rec: dict[str, dict] = {}
    for p in pays:
        start = first_sent.get(p["sale_id"])
        if start and p["paid_at"] >= start:
            r = rec.setdefault(p["sale_id"], {"sale_id": p["sale_id"], "sale_number": p["sale_number"], "client_name": p["client_name"],
                                              "first_message": start, "recovered": 0.0, "payments": 0})
            r["recovered"] += p["amount"]; r["payments"] += 1
    sent_counts = {}
    if rec:
        for row in await db.collection_messages.aggregate([{"$match": {"company_id": cid, "status": "sent_manual", "sale_id": {"$in": list(rec)}}},
                                                           {"$group": {"_id": "$sale_id", "n": {"$sum": 1}}}]).to_list(None):
            sent_counts[row["_id"]] = row["n"]
    recovered = sorted(({**r, "recovered": money(r["recovered"]), "messages_sent": sent_counts.get(k, 0)} for k, r in rec.items()), key=lambda x: -x["recovered"])

    billed = sum(s["total"] for s in sales)
    discounts = sum(s["discount"] for s in sales)
    cost = sum(s.get("cost_total", 0) for s in sales)
    received_sales = sum(p["amount"] for p in pays)
    expenses_in_period = sum(by_cat.values())
    return {
        "date_from": a, "date_to": b, "group": group,
        "billed": money(billed), "discounts": money(discounts), "sales_count": len(sales),
        "received_sales": money(received_sales), "other_income": money(paid_income),
        "expenses_paid": money(paid_expense), "expenses_pending": money(pending_expense),
        "cash_net": money(received_sales + paid_income - paid_expense),
        "gross_profit": money(billed - cost),
        "estimated_profit": money(billed - cost - expenses_in_period + paid_income),
        "recovered_total": money(sum(r["recovered"] for r in recovered)), "recovered_count": len(recovered),
        "recovered_by_sale": recovered,
        "series": points,
        "expenses_by_category": sorted(({"category": k, "total": money(v)} for k, v in by_cat.items()), key=lambda x: -x["total"]),
        "top_clients": top(by_client, "total"), "top_products": top(by_product, "total"), "by_seller": top(by_seller, "total"),
    }
