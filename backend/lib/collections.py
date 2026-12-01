"""Collections engine. Business rules live here (not in routes) so the cron, the UI and a
future AI admin all go through the same checks. Communication blocks ALWAYS win:
company messaging_block > client 'none' > sale/client mode must be 'auto'."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

from lib.catalog import COLLECTION_FREQUENCIES, DEFAULT_COLLECTION_TEMPLATE
from lib.dates import today_iso
from lib.db import db
from lib.util import new_id, now_iso
import os

EPS = 0.005
TZ = ZoneInfo(os.environ.get("APP_TZ", "America/Sao_Paulo"))


def _easter(y: int) -> date:
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    month = (h + l_ - 7 * m + 114) // 31
    day = ((h + l_ - 7 * m + 114) % 31) + 1
    return date(y, month, day)


def br_holidays(y: int) -> set[date]:
    """Brazilian national holidays + nationally observed Carnival and Corpus Christi."""
    e = _easter(y)
    fixed = [(1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (11, 20), (12, 25)]
    return {date(y, m, d) for m, d in fixed} | {e - timedelta(days=48), e - timedelta(days=47),
                                                 e - timedelta(days=2), e + timedelta(days=60)}


def is_blocked_day(d: date, skip: bool) -> bool:
    return skip and (d.weekday() == 6 or d in br_holidays(d.year))


def step_days(rule: dict) -> int:
    return rule.get("custom_days") or 1 if rule["frequency"] == "custom" else COLLECTION_FREQUENCIES[rule["frequency"]]


def shift_business(d: date, skip: bool) -> date:
    while is_blocked_day(d, skip):
        d += timedelta(days=1)
    return d


def next_run_on_or_after(rule: dict, after: date, skip: bool) -> date:
    """First scheduled slot >= `after`, never before start_date, shifted off Sundays/holidays."""
    start = date.fromisoformat(rule["start_date"])
    step = step_days(rule)
    if after <= start:
        return shift_business(start, skip)
    n = -(-(after - start).days // step)  # ceil
    return shift_business(start + timedelta(days=n * step), skip)


_RESTRICT = {"auto": 0, "manual": 1, "none": 2}


def effective_mode(client: dict, sale: dict) -> str:
    """The most restrictive of the client's preference and the sale override wins:
    a sale can tighten communication but never loosen the customer's choice."""
    modes = [m for m in (client.get("comm_mode") or "manual", sale.get("comm_mode")) if m in _RESTRICT]
    return max(modes, key=_RESTRICT.__getitem__)


def collectable(sale: dict, rule: dict, today: str) -> list[dict]:
    cutoff = (date.fromisoformat(today) - timedelta(days=rule.get("tolerance_days", 0))).isoformat()
    return [i for i in sale["installments"] if i["remaining"] > EPS and i["due_date"] <= cutoff]


async def check(company: dict, rule: dict, today: str) -> tuple[str, str | None, dict | None, dict | None]:
    """Returns (verdict, reason, sale, client). verdict: ok | blocked | stop | wait."""
    sale = await db.sales.find_one({"id": rule["sale_id"], "company_id": company["id"]}, {"_id": 0})
    client = await db.clients.find_one({"id": rule["client_id"], "company_id": company["id"]}, {"_id": 0})
    return evaluate(company, rule, sale, client, today)


async def preload(company_id: str, rules: list[dict]) -> tuple[dict, dict]:
    """Batch-load the sales and clients of many rules (2 queries instead of 2 per rule)."""
    sale_ids = list({r["sale_id"] for r in rules})
    client_ids = list({r["client_id"] for r in rules})
    sales = {s["id"]: s for s in await db.sales.find({"company_id": company_id, "id": {"$in": sale_ids}}, {"_id": 0}).to_list(len(sale_ids) or 1)}
    clients = {c["id"]: c for c in await db.clients.find({"company_id": company_id, "id": {"$in": client_ids}}, {"_id": 0}).to_list(len(client_ids) or 1)}
    return sales, clients


def evaluate(company: dict, rule: dict, sale: dict | None, client: dict | None, today: str) -> tuple[str, str | None, dict | None, dict | None]:
    """Pure version of check() for preloaded sale/client."""
    if not sale or not client:
        return "stop", "Venda ou cliente inexistente", sale, client
    if sale["status"] == "cancelled":
        return "stop", "Venda cancelada", sale, client
    if sale["balance"] <= EPS:
        return "stop", "Dívida quitada", sale, client
    if (company.get("settings") or {}).get("messaging_block"):
        return "blocked", "Bloqueio geral de mensagens da empresa ativo", sale, client
    mode = effective_mode(client, sale)
    if mode != "auto":
        return "blocked", f"Comunicação do cliente/venda: {'não enviar mensagens' if mode == 'none' else 'somente manual'}", sale, client
    if client.get("archived"):
        return "blocked", "Cliente arquivado", sale, client
    if not collectable(sale, rule, today):
        return "wait", "Nenhuma parcela vencida além da tolerância", sale, client
    return "ok", None, sale, client


def render(rule: dict, company: dict, client: dict, sale: dict, today: str) -> str:
    due = collectable(sale, rule, today) or [i for i in sale["installments"] if i["remaining"] > EPS]
    brl = lambda v: f"R$ {v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")  # noqa: E731
    first = min((i["due_date"] for i in due), default=None)
    return (rule.get("template") or DEFAULT_COLLECTION_TEMPLATE).format_map({
        "cliente": client["name"].split(" ")[0], "empresa": company["name"], "venda": sale["number"],
        "valor_vencido": brl(sum(i["remaining"] for i in due)), "saldo": brl(sale["balance"]),
        "vencimento": date.fromisoformat(first).strftime("%d/%m/%Y") if first else "-",
    })


async def stop_rules_for_sale(company_id: str, sale_id: str, status: str, reason: str) -> None:
    """Called on full payment ('completed') or cancellation ('cancelled')."""
    await db.collection_rules.update_many({"company_id": company_id, "sale_id": sale_id, "status": {"$in": ["active", "paused"]}},
                                          {"$set": {"status": status, "stop_reason": reason, "updated_at": now_iso()}})
    await db.collection_messages.update_many({"company_id": company_id, "sale_id": sale_id, "status": "queued_manual"},
                                             {"$set": {"status": "expired", "reason": reason, "updated_at": now_iso()}})


async def _log(rule: dict, run_date: str, status: str, reason: str | None, text: str | None = None,
               phone: str | None = None) -> bool:
    try:
        await db.collection_messages.insert_one({
            "id": new_id(), "company_id": rule["company_id"], "rule_id": rule["id"], "sale_id": rule["sale_id"],
            "sale_number": rule["sale_number"], "client_id": rule["client_id"], "client_name": rule["client_name"],
            "run_date": run_date, "kind": "collection", "channel": "whatsapp_manual", "status": status,
            "reason": reason, "text": text, "phone": phone, "created_at": now_iso(), "updated_at": now_iso(),
        })
        return True
    except DuplicateKeyError:  # unique (rule_id, run_date): never two messages for the same slot
        return False


async def process_company(company: dict, now: datetime | None = None) -> dict:
    now = (now or datetime.now(TZ)).astimezone(TZ)
    today, hhmm = now.date().isoformat(), now.strftime("%H:%M")
    s = company.get("settings") or {}
    skip = s.get("skip_sundays_holidays", True)
    win_start, win_end = s.get("collection_window_start", "08:00"), s.get("collection_window_end", "20:00")
    stats = {"queued": 0, "blocked": 0, "stopped": 0, "waiting": 0}
    if is_blocked_day(now.date(), skip) or not (win_start <= hhmm <= win_end):
        return stats
    rules = await db.collection_rules.find({"company_id": company["id"], "status": "active",
                                            "next_run_date": {"$lte": today}}, {"_id": 0}).to_list(5000)
    for rule in rules:
        if rule["next_run_date"] == today and hhmm < max(rule["send_time"], win_start):
            continue  # today's slot, but not yet its hour
        verdict, reason, sale, client = await check(company, rule, today)
        if verdict == "stop":
            await stop_rules_for_sale(company["id"], rule["sale_id"], "completed" if reason == "Dívida quitada" else "cancelled", reason or "")
            stats["stopped"] += 1
            continue
        sets: dict = {"last_run_date": today, "updated_at": now_iso()}
        if verdict == "ok":
            phone = client.get("whatsapp") or client.get("phone")
            if not phone:
                await _log(rule, today, "failed", "Cliente sem WhatsApp/telefone cadastrado")
            elif await _log(rule, today, "queued_manual", "WhatsApp oficial pendente de configuração — envio manual", render(rule, company, client, sale, today), phone):
                stats["queued"] += 1
                sets["messages_generated"] = rule.get("messages_generated", 0) + 1
        elif verdict == "blocked":
            await _log(rule, today, "blocked", reason)
            stats["blocked"] += 1
        else:
            stats["waiting"] += 1
        # Missed slots (downtime) are not replayed: the next run is always strictly after today.
        sets["next_run_date"] = next_run_on_or_after(rule, now.date() + timedelta(days=1), skip).isoformat()
        if sets.get("messages_generated", 0) >= rule["max_messages"]:
            sets.update(status="completed", stop_reason="Limite de mensagens atingido")
        await db.collection_rules.update_one({"id": rule["id"], "status": "active"}, {"$set": sets})
    return stats


async def process_all() -> None:
    company_ids = await db.collection_rules.distinct("company_id", {"status": "active", "next_run_date": {"$lte": today_iso()}})
    for cid in company_ids:
        company = await db.companies.find_one({"id": cid, "status": "active"}, {"_id": 0})
        if company and (company.get("modules") or {}).get("collections"):
            await process_company(company)
