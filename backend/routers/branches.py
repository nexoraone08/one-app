"""Branches (filiais, with own stock) and departments; consolidated per-unit report."""

from fastapi import APIRouter, Depends, HTTPException

from lib.audit import audit
from lib.db import db
from lib.tenancy import get_ctx, module_enabled, require_perm
from lib.util import money, new_id, now_iso
from models.schemas import BranchIn

router = APIRouter(prefix="/branches")


@router.get("")
async def list_branches(ctx: dict = Depends(get_ctx)):
    if not module_enabled(ctx["company"], "branches"):
        return []
    return await db.branches.find({"company_id": ctx["company_id"]}, {"_id": 0}).sort([("kind", 1), ("name", 1)]).to_list(500)


async def _validate(ctx: dict, body: BranchIn, own_id: str | None = None) -> None:
    if body.parent_id:
        parent = await db.branches.find_one({"id": body.parent_id, "company_id": ctx["company_id"], "kind": "branch"})
        if not parent or body.parent_id == own_id:
            raise HTTPException(status_code=422, detail="Filial superior inválida")
    if await db.branches.find_one({"company_id": ctx["company_id"], "name": body.name, "id": {"$ne": own_id}}):
        raise HTTPException(status_code=409, detail="Já existe uma unidade com este nome")


@router.post("")
async def create_branch(body: BranchIn, ctx: dict = Depends(require_perm("branches.manage"))):
    await _validate(ctx, body)
    doc = {"id": new_id(), "company_id": ctx["company_id"], **body.model_dump(), "created_at": now_iso()}
    await db.branches.insert_one(dict(doc))
    await audit(ctx, "branch.created", "branch", doc["id"], after=body.model_dump(), summary=f"{'Filial' if body.kind == 'branch' else 'Departamento'} {body.name} criado(a)")
    return doc


@router.put("/{branch_id}")
async def update_branch(branch_id: str, body: BranchIn, ctx: dict = Depends(require_perm("branches.manage"))):
    before = await db.branches.find_one({"id": branch_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Unidade não encontrada")
    if before["kind"] != body.kind:
        raise HTTPException(status_code=400, detail="Não é possível mudar o tipo da unidade")
    await _validate(ctx, body, branch_id)
    await db.branches.update_one({"id": branch_id, "company_id": ctx["company_id"]}, {"$set": body.model_dump()})
    if before["name"] != body.name:
        await db.sales.update_many({"company_id": ctx["company_id"], "branch_id": branch_id}, {"$set": {"branch_name": body.name}})
    await audit(ctx, "branch.updated", "branch", branch_id, before={k: before.get(k) for k in body.model_dump()}, after=body.model_dump(), summary=f"Unidade {body.name} alterada")
    return {**before, **body.model_dump()}


@router.get("/report")
async def report(date_from: str, date_to: str, ctx: dict = Depends(require_perm("finance.view"))):
    cid = ctx["company_id"]
    branches = await db.branches.find({"company_id": cid}, {"_id": 0}).to_list(500)
    rows = {b["id"]: {"branch_id": b["id"], "name": b["name"], "kind": b["kind"], "active": b["active"],
                      "sales": 0, "billed": 0.0, "received": 0.0, "pending": 0.0, "cost": 0.0} for b in branches}
    rows[None] = {"branch_id": None, "name": "Sem unidade", "kind": "none", "active": True, "sales": 0, "billed": 0.0, "received": 0.0, "pending": 0.0, "cost": 0.0}
    sales = await db.sales.find({"company_id": cid, "status": {"$ne": "cancelled"}, "date": {"$gte": date_from, "$lte": date_to}},
                                {"_id": 0, "id": 1, "branch_id": 1, "total": 1, "balance": 1, "cost_total": 1}).to_list(50000)
    by_sale = {}
    for s in sales:
        r = rows.get(s.get("branch_id")) or rows[None]
        r["sales"] += 1; r["billed"] += s["total"]; r["pending"] += s["balance"]; r["cost"] += s.get("cost_total", 0)
        by_sale[s["id"]] = r
    pays = await db.payments.find({"company_id": cid, "status": "confirmed", "paid_at": {"$gte": date_from, "$lte": date_to}},
                                  {"_id": 0, "sale_id": 1, "amount": 1}).to_list(100000)
    older = list({p["sale_id"] for p in pays} - set(by_sale))
    sale_branch = {s["id"]: s.get("branch_id") for s in await db.sales.find({"company_id": cid, "id": {"$in": older}}, {"_id": 0, "id": 1, "branch_id": 1}).to_list(len(older) or 1)}
    for p in pays:
        r = by_sale.get(p["sale_id"]) or rows.get(sale_branch.get(p["sale_id"])) or rows[None]
        r["received"] += p["amount"]
    out = [{**r, "billed": money(r["billed"]), "received": money(r["received"]), "pending": money(r["pending"]),
            "gross_profit": money(r["billed"] - r["cost"])} for r in rows.values() if r["sales"] or r["received"] or r["branch_id"]]
    for r in out:
        r.pop("cost", None)
    total = {k: money(sum(r[k] for r in out)) for k in ("billed", "received", "pending", "gross_profit")}
    return {"rows": sorted(out, key=lambda r: -r["billed"]), "consolidated": {**total, "sales": sum(r["sales"] for r in out)}}
