"""Clients: CRUD, archive, search/filter, communication preference, history, LGPD export."""

import re

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.audit import audit
from lib.db import db
from lib.tenancy import enforce_limit, require_perm
from lib.util import new_id, now_iso
from models.schemas import ClientCommUpdate, ClientIn

router = APIRouter()


async def _get(ctx: dict, client_id: str) -> dict:
    doc = await db.clients.find_one({"id": client_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Cliente não encontrado")
    return doc


async def _balances(company_id: str, client_ids: list[str]) -> dict[str, dict]:
    rows = await db.sales.aggregate([
        {"$match": {"company_id": company_id, "client_id": {"$in": client_ids}, "status": {"$ne": "cancelled"}}},
        {"$group": {"_id": "$client_id", "total": {"$sum": "$total"}, "balance": {"$sum": "$balance"},
                    "count": {"$sum": 1}}},
    ]).to_list(None)
    return {r["_id"]: {"total_bought": round(r["total"], 2), "balance": round(r["balance"], 2),
                       "sales_count": r["count"]} for r in rows}


@router.get("/clients")
async def list_clients(q: str | None = None, status: str = Query(default="active", pattern="^(active|archived|all)$"),
                       comm_mode: str | None = None, debt: bool = False,
                       ctx: dict = Depends(require_perm("clients.view"))):
    query: dict = {"company_id": ctx["company_id"]}
    if status != "all":
        query["archived"] = status == "archived"
    if comm_mode:
        query["comm_mode"] = comm_mode
    if q:
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"name": rx}, {"phone": rx}, {"whatsapp": rx}, {"email": rx}, {"document": rx}]
    docs = await db.clients.find(query, {"_id": 0}).sort("name", 1).to_list(2000)
    stats = await _balances(ctx["company_id"], [d["id"] for d in docs])
    out = [{**d, **stats.get(d["id"], {"total_bought": 0, "balance": 0, "sales_count": 0})} for d in docs]
    if debt:
        out = [c for c in out if c["balance"] > 0]
    return out


@router.post("/clients")
async def create_client(body: ClientIn, ctx: dict = Depends(require_perm("clients.manage"))):
    await enforce_limit(ctx, "clients", await db.clients.count_documents({"company_id": ctx["company_id"]}))
    doc = {"id": new_id(), "company_id": ctx["company_id"], **body.model_dump(),
           "comm_mode": (ctx["company"].get("settings") or {}).get("default_comm_mode", "manual"),
           "archived": False, "created_by": ctx["user"]["user_id"], "created_at": now_iso()}
    await db.clients.insert_one(dict(doc))
    await audit(ctx, "client.created", "client", doc["id"], after=body.model_dump(), summary=f"Cliente {body.name} cadastrado")
    return doc


@router.get("/clients/{client_id}")
async def get_client(client_id: str, ctx: dict = Depends(require_perm("clients.view"))):
    client = await _get(ctx, client_id)
    sales = await db.sales.find({"company_id": ctx["company_id"], "client_id": client_id}, {"_id": 0}) \
        .sort("created_at", -1).to_list(500)
    payments = await db.payments.find({"company_id": ctx["company_id"], "client_id": client_id}, {"_id": 0}) \
        .sort("paid_at", -1).to_list(1000)
    comm_log = await db.audit_logs.find({"company_id": ctx["company_id"], "entity": "client", "entity_id": client_id,
                                         "action": "communication.client_mode"}, {"_id": 0}) \
        .sort("created_at", -1).to_list(50)
    stats = (await _balances(ctx["company_id"], [client_id])).get(client_id, {"total_bought": 0, "balance": 0, "sales_count": 0})
    return {**client, **stats, "sales": sales, "payments": payments, "comm_log": comm_log}


@router.put("/clients/{client_id}")
async def update_client(client_id: str, body: ClientIn, ctx: dict = Depends(require_perm("clients.manage"))):
    before = await _get(ctx, client_id)
    changes = body.model_dump()
    await db.clients.update_one({"id": client_id, "company_id": ctx["company_id"]}, {"$set": {**changes, "updated_at": now_iso()}})
    diff_before = {k: before.get(k) for k in changes if before.get(k) != changes[k]}
    await audit(ctx, "client.updated", "client", client_id, before=diff_before,
                after={k: changes[k] for k in diff_before}, summary=f"Cliente {body.name} editado")
    # Keep denormalized name on sales in sync
    if before.get("name") != body.name:
        await db.sales.update_many({"company_id": ctx["company_id"], "client_id": client_id}, {"$set": {"client_name": body.name}})
    return {**before, **changes}


@router.post("/clients/{client_id}/archive")
async def archive_client(client_id: str, archived: bool = True, ctx: dict = Depends(require_perm("clients.manage"))):
    client = await _get(ctx, client_id)
    await db.clients.update_one({"id": client_id, "company_id": ctx["company_id"]}, {"$set": {"archived": archived}})
    await audit(ctx, "client.archived" if archived else "client.restored", "client", client_id,
                before={"archived": client.get("archived")}, after={"archived": archived},
                summary=f"Cliente {client['name']} {'arquivado' if archived else 'restaurado'}")
    return {"ok": True, "archived": archived}


@router.patch("/clients/{client_id}/communication")
async def set_comm_mode(client_id: str, body: ClientCommUpdate, ctx: dict = Depends(require_perm("clients.communication"))):
    client = await _get(ctx, client_id)
    if client.get("comm_mode") == body.comm_mode:
        return {"ok": True, "comm_mode": body.comm_mode}
    await db.clients.update_one({"id": client_id, "company_id": ctx["company_id"]},
                                {"$set": {"comm_mode": body.comm_mode, "comm_mode_updated_at": now_iso()}})
    await audit(ctx, "communication.client_mode", "client", client_id, before={"comm_mode": client.get("comm_mode")},
                after={"comm_mode": body.comm_mode, "reason": body.reason},
                summary=f"Comunicação de {client['name']} alterada para {body.comm_mode}")
    return {"ok": True, "comm_mode": body.comm_mode}


@router.get("/clients/{client_id}/export")
async def export_client(client_id: str, ctx: dict = Depends(require_perm("clients.manage"))):
    """LGPD data-subject access: everything stored about this client in this company."""
    data = await get_client(client_id, ctx)
    await audit(ctx, "lgpd.export", "client", client_id, summary=f"Dados de {data['name']} exportados (LGPD)")
    return data
