"""Public, unauthenticated surfaces: the shared catalog and the client portal.
Portal access = an unguessable token (only its SHA-256 is stored), bound to ONE client of ONE
company, expiring and revocable. Responses never include cost, notes or other clients' data."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from lib.audit import audit
from lib.db import db
from lib.tenancy import require_perm
from lib.util import new_id, now_iso

router = APIRouter()
PORTAL_DAYS = 90


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@router.get("/public/catalog/{slug}")
async def public_catalog(slug: str):
    company = await db.companies.find_one({"settings.catalog_slug": slug.lower(), "settings.catalog_enabled": True, "status": "active"}, {"_id": 0})
    if not company:
        raise HTTPException(status_code=404, detail="Catálogo não encontrado")
    products = await db.products.find({"company_id": company["id"], "active": True, "in_catalog": {"$ne": False}},
                                      {"_id": 0, "id": 1, "name": 1, "code": 1, "category": 1, "description": 1, "image_url": 1,
                                       "price": 1, "unit": 1, "track_stock": 1, "stock_qty": 1}).sort("name", 1).to_list(2000)
    stock_on = bool((company.get("modules") or {}).get("stock"))
    for p in products:
        tracked = stock_on and p.pop("track_stock", False)
        qty = p.pop("stock_qty", 0)
        p["availability"] = "on_order" if tracked and qty <= 0 else "available"
    return {"company": company["name"], "whatsapp": (company.get("settings") or {}).get("catalog_whatsapp"), "products": products}


@router.post("/clients/{client_id}/portal-link")
async def create_portal_link(client_id: str, ctx: dict = Depends(require_perm("clients.manage"))):
    client = await db.clients.find_one({"id": client_id, "company_id": ctx["company_id"]}, {"_id": 0, "name": 1})
    if not client:
        raise HTTPException(status_code=404, detail="Cliente não encontrado")
    # One live link per client: issuing a new one revokes the previous.
    await db.portal_tokens.update_many({"company_id": ctx["company_id"], "client_id": client_id, "revoked": False}, {"$set": {"revoked": True}})
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=PORTAL_DAYS)).isoformat()
    await db.portal_tokens.insert_one({"id": new_id(), "company_id": ctx["company_id"], "client_id": client_id, "token_hash": _hash(token),
                                       "revoked": False, "expires_at": expires, "created_by": ctx["user"]["user_id"], "created_at": now_iso()})
    await audit(ctx, "portal.link_created", "client", client_id, after={"expires_at": expires}, summary=f"Link da Área do Cliente gerado para {client['name']}")
    return {"token": token, "path": f"/portal/{token}", "expires_at": expires}


@router.get("/clients/{client_id}/portal-link")
async def portal_link_status(client_id: str, ctx: dict = Depends(require_perm("clients.view"))):
    t = await db.portal_tokens.find_one({"company_id": ctx["company_id"], "client_id": client_id, "revoked": False}, {"_id": 0, "token_hash": 0},
                                        sort=[("created_at", -1)])
    active = bool(t and t["expires_at"] > now_iso())
    return {"active": active, "expires_at": t["expires_at"] if t else None, "created_at": t["created_at"] if t else None}


@router.delete("/clients/{client_id}/portal-link")
async def revoke_portal_link(client_id: str, ctx: dict = Depends(require_perm("clients.manage"))):
    res = await db.portal_tokens.update_many({"company_id": ctx["company_id"], "client_id": client_id, "revoked": False}, {"$set": {"revoked": True}})
    await audit(ctx, "portal.link_revoked", "client", client_id, summary="Link da Área do Cliente revogado")
    return {"ok": True, "revoked": res.modified_count}


@router.get("/public/portal/{token}")
async def portal(token: str):
    t = await db.portal_tokens.find_one({"token_hash": _hash(token), "revoked": False}, {"_id": 0})
    if not t or t["expires_at"] < now_iso():
        raise HTTPException(status_code=404, detail="Link inválido, expirado ou revogado")
    cid, client_id = t["company_id"], t["client_id"]
    company = await db.companies.find_one({"id": cid, "status": "active"}, {"_id": 0, "name": 1, "document": 1, "phone": 1, "settings.catalog_whatsapp": 1})
    client = await db.clients.find_one({"id": client_id, "company_id": cid}, {"_id": 0, "name": 1})
    if not company or not client:
        raise HTTPException(status_code=404, detail="Link inválido")
    sales = await db.sales.find({"company_id": cid, "client_id": client_id}, {"_id": 0, "id": 1, "number": 1, "date": 1, "items.name": 1, "items.quantity": 1,
                                                                             "items.unit": 1, "items.unit_price": 1, "items.total": 1, "subtotal": 1, "discount": 1,
                                                                             "total": 1, "paid_total": 1, "balance": 1, "status": 1, "installments": 1,
                                                                             "payment_type": 1}).sort("date", -1).to_list(500)
    payments = await db.payments.find({"company_id": cid, "client_id": client_id, "status": "confirmed"},
                                      {"_id": 0, "id": 1, "sale_id": 1, "sale_number": 1, "installment_number": 1, "amount": 1, "method": 1, "paid_at": 1}).sort("paid_at", -1).to_list(2000)
    from routers.sales import present_sale  # noqa: PLC0415
    live = [s for s in sales if s["status"] != "cancelled"]
    await db.portal_tokens.update_one({"token_hash": t["token_hash"]}, {"$set": {"last_access_at": now_iso()}})
    return {
        "company": {"name": company["name"], "document": company.get("document"), "phone": company.get("phone"),
                    "whatsapp": (company.get("settings") or {}).get("catalog_whatsapp")},
        "client": client["name"],
        "balance": round(sum(s["balance"] for s in live), 2), "total_bought": round(sum(s["total"] for s in live), 2),
        "sales": [present_sale({**s, "client_name": client["name"]}) for s in sales], "payments": payments,
        "expires_at": t["expires_at"],
    }
