"""Products/catalog with optional stock control and stock movements."""

import re

from fastapi import APIRouter, Depends, HTTPException

from lib.audit import audit
from lib.db import db
from lib.tenancy import module_enabled, require_perm
from lib.util import money, new_id, now_iso
from models.schemas import ProductIn, StockMoveIn

router = APIRouter()


def _present(p: dict) -> dict:
    margin = round((p["price"] - p["cost"]) / p["price"] * 100, 1) if p.get("price") else 0.0
    low = bool(p.get("track_stock") and p.get("stock_qty", 0) <= p.get("min_stock", 0))
    return {**p, "margin_pct": margin, "low_stock": low}


async def _get(ctx: dict, product_id: str) -> dict:
    doc = await db.products.find_one({"id": product_id, "company_id": ctx["company_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Produto não encontrado")
    return doc


async def record_movement(ctx: dict, product: dict, qty_delta: float, mtype: str, reason: str,
                          ref: str | None = None, branch_id: str | None = None) -> None:
    inc = {"stock_qty": qty_delta, **({f"stock_by_branch.{branch_id}": qty_delta} if branch_id else {})}
    await db.products.update_one({"id": product["id"], "company_id": ctx["company_id"]}, {"$inc": inc})
    after = await db.products.find_one({"id": product["id"]}, {"_id": 0, "stock_qty": 1})
    await db.stock_movements.insert_one({
        "id": new_id(), "company_id": ctx["company_id"], "product_id": product["id"], "product_name": product["name"],
        "type": mtype, "quantity": qty_delta, "balance_after": after["stock_qty"] if after else None,
        "reason": reason, "ref": ref, "branch_id": branch_id, "actor_id": ctx["user"]["user_id"],
        "actor_name": ctx["user"].get("name") or ctx["user"].get("email"), "created_at": now_iso(),
    })


@router.get("/products")
async def list_products(q: str | None = None, active: bool | None = None, category: str | None = None,
                        ctx: dict = Depends(require_perm("products.view"))):
    query: dict = {"company_id": ctx["company_id"]}
    if active is not None:
        query["active"] = active
    if category:
        query["category"] = category
    if q:
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"name": rx}, {"code": rx}, {"category": rx}]
    docs = await db.products.find(query, {"_id": 0}).sort("name", 1).to_list(5000)
    return [_present(d) for d in docs]


@router.post("/products")
async def create_product(body: ProductIn, ctx: dict = Depends(require_perm("products.manage"))):
    if body.code and await db.products.find_one({"company_id": ctx["company_id"], "code": body.code}):
        raise HTTPException(status_code=409, detail="Já existe um produto com este código")
    doc = {"id": new_id(), "company_id": ctx["company_id"], **body.model_dump(), "cost": money(body.cost),
           "price": money(body.price), "stock_qty": 0, "created_at": now_iso()}
    await db.products.insert_one(dict(doc))
    await audit(ctx, "product.created", "product", doc["id"], after=body.model_dump(), summary=f"Produto {body.name} cadastrado")
    return _present(doc)


@router.put("/products/{product_id}")
async def update_product(product_id: str, body: ProductIn, ctx: dict = Depends(require_perm("products.manage"))):
    before = await _get(ctx, product_id)
    if body.code and await db.products.find_one({"company_id": ctx["company_id"], "code": body.code, "id": {"$ne": product_id}}):
        raise HTTPException(status_code=409, detail="Já existe um produto com este código")
    changes = {**body.model_dump(), "cost": money(body.cost), "price": money(body.price)}
    await db.products.update_one({"id": product_id, "company_id": ctx["company_id"]}, {"$set": {**changes, "updated_at": now_iso()}})
    diff = {k: before.get(k) for k in changes if before.get(k) != changes[k]}
    await audit(ctx, "product.updated", "product", product_id, before=diff, after={k: changes[k] for k in diff},
                summary=f"Produto {body.name} editado")
    return _present({**before, **changes})


@router.post("/products/{product_id}/stock")
async def move_stock(product_id: str, body: StockMoveIn, ctx: dict = Depends(require_perm("stock.manage"))):
    product = await _get(ctx, product_id)
    if not product.get("track_stock"):
        raise HTTPException(status_code=400, detail="Este produto não controla estoque")
    current = product.get("stock_qty", 0)
    if body.type == "in":
        delta = body.quantity
    elif body.type == "out":
        delta = -body.quantity
    else:  # adjust sets the absolute counted quantity
        delta = body.quantity - current
    if body.branch_id and not await db.branches.find_one({"id": body.branch_id, "company_id": ctx["company_id"], "kind": "branch"}):
        raise HTTPException(status_code=404, detail="Filial não encontrada")
    if body.type == "adjust" and body.branch_id:  # adjust counts the branch's own quantity
        delta = body.quantity - (product.get("stock_by_branch") or {}).get(body.branch_id, 0)
    location_qty = (product.get("stock_by_branch") or {}).get(body.branch_id, 0) if body.branch_id else current
    if location_qty + delta < 0 and not (ctx["company"].get("settings") or {}).get("allow_negative_stock", True):
        raise HTTPException(status_code=400, detail="Estoque insuficiente")
    await record_movement(ctx, product, delta, body.type, body.reason or "Movimentação manual", branch_id=body.branch_id)
    await audit(ctx, f"stock.{body.type}", "product", product_id, before={"stock_qty": current},
                after={"stock_qty": current + delta}, summary=f"Estoque de {product['name']}: {current} → {current + delta}")
    return _present(await _get(ctx, product_id))


@router.get("/products/{product_id}/movements")
async def movements(product_id: str, ctx: dict = Depends(require_perm("products.view"))):
    await _get(ctx, product_id)
    return await db.stock_movements.find({"company_id": ctx["company_id"], "product_id": product_id}, {"_id": 0}) \
        .sort("created_at", -1).to_list(500)


_ = module_enabled
