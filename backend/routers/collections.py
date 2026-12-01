"""Collections (cobranças): one rule per sale, manual-send queue, calendar, cron entry point."""

import hmac
import os
from datetime import date, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request

from lib import collections as engine
from lib.audit import audit
from lib.dates import today_iso
from lib.db import db
from lib.tenancy import require_perm
from lib.util import now_iso
from models.schemas import CollectionRuleIn, CollectionRuleUpdate

router = APIRouter()
FREQ_LABEL = {"daily": "Diária", "every_2": "A cada 2 dias", "every_3": "A cada 3 dias", "weekly": "Semanal", "custom": "Personalizada"}


def _skip(ctx: dict) -> bool:
    return (ctx["company"].get("settings") or {}).get("skip_sundays_holidays", True)


def _valid_date(v: str) -> str:
    try:
        return date.fromisoformat(v).isoformat()
    except ValueError:
        raise HTTPException(status_code=422, detail="Data inválida")


async def _rule(ctx: dict, rule_id: str) -> dict:
    r = await db.collection_rules.find_one({"id": rule_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Cobrança não encontrada")
    return r


def _on_hold(rule: dict, today: str) -> str | None:
    """Temporary, non-persisted reasons a queued message cannot be sent right now.
    A rule 'completed' by reaching max_messages still lets its last queued message go out."""
    if rule["status"] == "paused":
        return "Cobrança pausada"
    if rule["status"] == "cancelled":
        return "Cobrança cancelada"
    if rule.get("start_date", "") > today:
        return "Antes da data de início da cobrança"
    return None


@router.get("/collections/rules")
async def list_rules(ctx: dict = Depends(require_perm("collections.view"))):
    rules = await db.collection_rules.find({"company_id": ctx["company_id"]}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    today = today_iso()
    sales, clients = await engine.preload(ctx["company_id"], [r for r in rules if r["status"] == "active"])
    out = []
    for r in rules:
        verdict, reason = "ok", None
        if r["status"] == "active":
            verdict, reason, _, _ = engine.evaluate(ctx["company"], r, sales.get(r["sale_id"]), clients.get(r["client_id"]), today)
        out.append({**r, "frequency_label": FREQ_LABEL[r["frequency"]], "current_check": verdict, "current_reason": reason})
    return out


@router.post("/collections/rules")
async def create_rule(body: CollectionRuleIn, ctx: dict = Depends(require_perm("collections.manage"))):
    if body.frequency == "custom" and not body.custom_days:
        raise HTTPException(status_code=422, detail="Informe o intervalo em dias da frequência personalizada")
    sale = await db.sales.find_one({"id": body.sale_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not sale:
        raise HTTPException(status_code=404, detail="Venda não encontrada")
    if sale["status"] in ("cancelled", "paid"):
        raise HTTPException(status_code=400, detail="Venda quitada ou cancelada não pode ser cobrada")
    if await db.collection_rules.find_one({"company_id": ctx["company_id"], "sale_id": body.sale_id, "status": {"$in": ["active", "paused"]}}):
        raise HTTPException(status_code=409, detail="Esta venda já possui uma cobrança configurada")
    start = _valid_date(body.start_date)
    if start < today_iso():
        raise HTTPException(status_code=422, detail="A data de início não pode ser no passado")
    rule = {"id": engine.new_id(), "company_id": ctx["company_id"], "sale_id": sale["id"], "sale_number": sale["number"],
            "client_id": sale["client_id"], "client_name": sale["client_name"], **body.model_dump(exclude={"sale_id"}),
            "start_date": start, "status": "active", "messages_generated": 0, "messages_sent": 0,
            "created_by": ctx["user"]["user_id"], "created_at": now_iso()}
    rule["next_run_date"] = engine.next_run_on_or_after(rule, date.fromisoformat(start), _skip(ctx)).isoformat()
    await db.collection_rules.insert_one(dict(rule))
    await audit(ctx, "collection.created", "collection", rule["id"], after={k: rule[k] for k in ("start_date", "send_time", "frequency", "max_messages", "tolerance_days")},
                summary=f"Cobrança configurada para a venda #{sale['number']} ({sale['client_name']}) a partir de {start}")
    verdict, reason, _, _ = await engine.check(ctx["company"], rule, today_iso())
    return {**rule, "frequency_label": FREQ_LABEL[rule["frequency"]], "current_check": verdict, "current_reason": reason}


@router.patch("/collections/rules/{rule_id}")
async def update_rule(rule_id: str, body: CollectionRuleUpdate, ctx: dict = Depends(require_perm("collections.manage"))):
    rule = await _rule(ctx, rule_id)
    if rule["status"] in ("cancelled", "completed"):
        raise HTTPException(status_code=400, detail="Cobrança encerrada não pode ser alterada")
    changes = body.model_dump(exclude_none=True)
    if "start_date" in changes:
        changes["start_date"] = _valid_date(changes["start_date"])
        if changes["start_date"] < today_iso() and changes["start_date"] != rule["start_date"]:
            raise HTTPException(status_code=422, detail="A data de início não pode ser no passado")
    merged = {**rule, **changes}
    if merged["frequency"] == "custom" and not merged.get("custom_days"):
        raise HTTPException(status_code=422, detail="Informe o intervalo em dias")
    if merged["status"] == "active":  # reschedule from today (or start), never replaying the past
        base = max(date.fromisoformat(today_iso()), date.fromisoformat(merged["start_date"]))
        if merged.get("last_run_date") == today_iso():
            base += timedelta(days=1)
        changes["next_run_date"] = engine.next_run_on_or_after(merged, base, _skip(ctx)).isoformat()
    changes["updated_at"] = now_iso()
    await db.collection_rules.update_one({"id": rule_id, "company_id": ctx["company_id"]}, {"$set": changes})
    if changes.get("status") == "cancelled":
        await db.collection_messages.update_many({"rule_id": rule_id, "status": "queued_manual"}, {"$set": {"status": "expired", "reason": "Cobrança cancelada"}})
    action = {"paused": "collection.paused", "active": "collection.resumed", "cancelled": "collection.cancelled"}.get(changes.get("status", ""), "collection.updated")
    await audit(ctx, action, "collection", rule_id, before={k: rule.get(k) for k in changes if k != "updated_at"},
                after={k: v for k, v in changes.items() if k != "updated_at"}, summary=f"Cobrança da venda #{rule['sale_number']}: {action.split('.')[1]}")
    return {**merged, **changes, "frequency_label": FREQ_LABEL[merged["frequency"]]}


@router.get("/collections/messages")
async def messages(status: str | None = None, ctx: dict = Depends(require_perm("collections.view"))):
    # Lazy tick: the queue is up to date the moment someone opens it (cron covers the rest).
    if ctx["company"].get("modules", {}).get("collections"):
        await engine.process_company(ctx["company"])
    q: dict = {"company_id": ctx["company_id"]}
    if status:
        q["status"] = status
    docs = await db.collection_messages.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    today = today_iso()
    queued = [m for m in docs if m["status"] == "queued_manual"]
    rule_ids = list({m["rule_id"] for m in queued})
    rules = {r["id"]: r for r in await db.collection_rules.find({"company_id": ctx["company_id"], "id": {"$in": rule_ids}}, {"_id": 0}).to_list(len(rule_ids) or 1)}
    sales, clients = await engine.preload(ctx["company_id"], list(rules.values()))
    for m in queued:  # queued text always reflects the CURRENT balance and blocks
        rule = rules.get(m["rule_id"])
        verdict, reason, sale, client = (engine.evaluate(ctx["company"], rule, sales.get(rule["sale_id"]), clients.get(rule["client_id"]), today)
                                         if rule else ("stop", "Cobrança removida", None, None))
        hold = _on_hold(rule, today) if rule and verdict == "ok" else None
        if hold:  # temporary: shown as not sendable, but stays queued so resuming restores it
            m.update(status="blocked", reason=hold)
        elif verdict != "ok":  # blocked / stopped / not due anymore → never sendable
            await db.collection_messages.update_one({"id": m["id"], "company_id": ctx["company_id"]}, {"$set": {"status": "blocked" if verdict == "blocked" else "expired", "reason": reason}})
            m.update(status="blocked" if verdict == "blocked" else "expired", reason=reason)
        elif sale and client:
            m["text"] = engine.render(rule, ctx["company"], client, sale, today)
    return docs


@router.post("/collections/messages/{message_id}/{action}")
async def message_action(message_id: str, action: str, ctx: dict = Depends(require_perm("collections.manage"))):
    if action not in ("sent", "dismiss"):
        raise HTTPException(status_code=404)
    msg = await db.collection_messages.find_one({"id": message_id, "company_id": ctx["company_id"], "status": "queued_manual"}, {"_id": 0})
    if not msg:
        raise HTTPException(status_code=409, detail="Mensagem não está mais na fila")
    if action == "sent":  # re-check blocks at the very last moment
        rule = await db.collection_rules.find_one({"id": msg["rule_id"], "company_id": ctx["company_id"]}, {"_id": 0})
        verdict, reason, _, _ = await engine.check(ctx["company"], rule, today_iso()) if rule else ("stop", "Cobrança removida", None, None)
        hold = _on_hold(rule, today_iso()) if rule and verdict == "ok" else None
        if hold:
            raise HTTPException(status_code=409, detail=f"Envio bloqueado: {hold}")
        if verdict != "ok":
            await db.collection_messages.update_one({"id": message_id, "company_id": ctx["company_id"]},
                                                    {"$set": {"status": "blocked" if verdict == "blocked" else "expired", "reason": reason}})
            raise HTTPException(status_code=409, detail=f"Envio bloqueado: {reason}")
    new_status = "sent_manual" if action == "sent" else "dismissed"
    res = await db.collection_messages.update_one({"id": message_id, "status": "queued_manual"},
                                                  {"$set": {"status": new_status, "sent_by": ctx["user"]["user_id"], "updated_at": now_iso(),
                                                            **({"sent_date": today_iso()} if action == "sent" else {})}})
    if res.modified_count and action == "sent":
        await db.collection_rules.update_one({"id": msg["rule_id"]}, {"$inc": {"messages_sent": 1}})
    await audit(ctx, f"collection.message_{new_status}", "collection", msg["rule_id"],
                summary=f"Cobrança da venda #{msg['sale_number']} ({msg['client_name']}) {'enviada manualmente' if action == 'sent' else 'descartada'}")
    return {"ok": True, "status": new_status}


@router.get("/collections/calendar")
async def calendar(month: str, ctx: dict = Depends(require_perm("collections.view"))):
    try:
        first = date.fromisoformat(f"{month}-01")
    except ValueError:
        raise HTTPException(status_code=422, detail="Mês inválido (AAAA-MM)")
    last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    skip, today = _skip(ctx), date.fromisoformat(today_iso())
    days: dict[str, dict] = {(first + timedelta(days=i)).isoformat(): {"scheduled": [], "messages": [], "holiday": engine.is_blocked_day(first + timedelta(days=i), skip)}
                             for i in range((last - first).days + 1)}
    msgs = await db.collection_messages.find({"company_id": ctx["company_id"], "run_date": {"$gte": first.isoformat(), "$lte": last.isoformat()}},
                                             {"_id": 0, "text": 0}).to_list(5000)
    for m in msgs:
        days[m["run_date"]]["messages"].append(m)
    rules = await db.collection_rules.find({"company_id": ctx["company_id"], "status": {"$in": ["active", "paused"]}}, {"_id": 0}).to_list(5000)
    for r in rules:
        if r["status"] != "active":
            continue
        remaining = r["max_messages"] - r.get("messages_generated", 0)
        d = date.fromisoformat(r["next_run_date"])
        while d <= last and remaining > 0:
            if d >= first and d >= today and not any(m["rule_id"] == r["id"] for m in days[d.isoformat()]["messages"]):
                days[d.isoformat()]["scheduled"].append({"rule_id": r["id"], "sale_id": r["sale_id"], "sale_number": r["sale_number"],
                                                         "client_name": r["client_name"], "send_time": r["send_time"]})
            remaining -= 1
            d = engine.next_run_on_or_after(r, d + timedelta(days=1), skip)
    paused = [{"rule_id": r["id"], "sale_number": r["sale_number"], "client_name": r["client_name"]} for r in rules if r["status"] == "paused"]
    return {"month": month, "days": [{"date": k, **v} for k, v in days.items()], "paused": paused}


async def _cron_guard(request: Request, name: str) -> bool:
    """Bearer check + run-id dedup. Returns False when this run was already handled."""
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    if not secret or not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="unauthorized")
    run_id = request.headers.get("x-webhook-id")
    if not run_id:
        try:
            run_id = (await request.json()).get("run_id")
        except Exception:
            raise HTTPException(status_code=400, detail="invalid body")
    if run_id:
        try:
            await db.cron_runs.insert_one({"_id": f"{name}:{run_id}", "at": now_iso()})
        except Exception:
            return False
    return True


@router.post("/cron/daily-summary")
async def cron_daily(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    if not await _cron_guard(request, "daily"):
        return {"ok": True, "duplicate": True}
    from routers.ai import daily_all  # noqa: PLC0415
    background.add_task(daily_all)
    return {"ok": True}


@router.post("/cron/collections")
async def cron_collections(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    if not secret or not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="unauthorized")
    run_id = request.headers.get("x-webhook-id")
    if not run_id:
        try:
            run_id = (await request.json()).get("run_id")
        except Exception:
            raise HTTPException(status_code=400, detail="invalid body")
    if run_id:
        try:
            await db.cron_runs.insert_one({"_id": f"collections:{run_id}", "at": now_iso()})
        except Exception:
            return {"ok": True, "duplicate": True}
    background.add_task(engine.process_all)
    return {"ok": True}
