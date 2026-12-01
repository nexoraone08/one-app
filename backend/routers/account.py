"""/me, company onboarding, company switch, settings, integrations, audit log."""

import os
import re

from pymongo.errors import DuplicateKeyError

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.audit import audit
from lib.catalog import (COMM_MODES, INTEGRATIONS, MODULES, PAYMENT_METHODS, PERMISSIONS,
                         ROLE_LABELS, ROLES, TRIAL_DAYS, TRIAL_PLAN)
from lib.db import db
from lib.tenancy import (current_user, effective_permissions, get_ctx, module_enabled, plan_for,
                         require_perm, subscription_state)
from lib.util import new_id, now_iso
from models.schemas import CompanyCreate, CompanyUpdate, OwnerSettingsUpdate

router = APIRouter()

SETTINGS_DEFAULTS = {"messaging_block": False, "default_comm_mode": "manual", "stock_auto_deduct": True,
                     "allow_negative_stock": True, "collection_window_start": "08:00",
                     "collection_window_end": "20:00", "skip_sundays_holidays": True,
                     "catalog_enabled": False, "catalog_slug": None, "catalog_whatsapp": None}


async def _accept_invites(user: dict) -> None:
    if not (user.get("email_verified") and user.get("email")):
        return
    invites = await db.memberships.find({"email": user["email"], "status": "invited"}, {"_id": 0}).to_list(50)
    for inv in invites:
        res = await db.memberships.update_one(
            {"id": inv["id"], "status": "invited"},
            {"$set": {"user_id": user["user_id"], "status": "active", "name": user.get("name") or inv.get("name"),
                      "accepted_at": now_iso()}},
        )
        if res.modified_count:
            await audit({"user": user}, "member.accepted", "member", inv["id"], company_id=inv["company_id"],
                        summary=f"{user['email']} aceitou o convite")


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    await _accept_invites(user)
    memberships = await db.memberships.find({"user_id": user["user_id"], "status": "active"}, {"_id": 0}).to_list(100)
    ids = [m["company_id"] for m in memberships]
    companies = {c["id"]: c for c in await db.companies.find({"id": {"$in": ids}}, {"_id": 0}).to_list(100)}
    return {
        "user": {k: user.get(k) for k in ("user_id", "email", "name", "image_url", "platform_admin")},
        "companies": [
            {"id": m["company_id"], "name": companies[m["company_id"]]["name"], "role": m["role"],
             "status": companies[m["company_id"]].get("status", "active")}
            for m in memberships if m["company_id"] in companies
        ],
    }


@router.get("/catalog")
async def catalog():
    return {
        "roles": [{"key": r, "label": ROLE_LABELS[r]} for r in ROLES],
        "permissions": [{"key": k, "label": v} for k, v in PERMISSIONS.items()],
        "modules": [{"key": k, **v} for k, v in MODULES.items()],
        "comm_modes": [{"key": k, "label": v} for k, v in COMM_MODES.items()],
        "payment_methods": [{"key": k, "label": v} for k, v in PAYMENT_METHODS.items()],
    }


@router.post("/companies")
async def create_company(body: CompanyCreate, user: dict = Depends(current_user)):
    owned = await db.memberships.count_documents({"user_id": user["user_id"], "role": "owner"})
    if owned >= 5:
        raise HTTPException(status_code=400, detail="Limite de empresas por proprietário atingido")
    cid = new_id()
    now = datetime.now(timezone.utc)
    company = {
        "id": cid, **body.model_dump(), "status": "active", "owner_id": user["user_id"],
        "subscription": {"plan_id": TRIAL_PLAN, "status": "trialing", "started_at": now.isoformat(),
                         "trial_ends_at": (now + timedelta(days=TRIAL_DAYS)).isoformat()},
        "modules": {"stock": True, "finance": True, "collections": True, "ai": False, "branches": False},
        "settings": {"messaging_block": False, "default_comm_mode": "manual",
                     "stock_auto_deduct": True, "allow_negative_stock": True,
                     "collection_window_start": "08:00", "collection_window_end": "20:00",
                     "skip_sundays_holidays": True},
        "created_at": now.isoformat(),
    }
    await db.companies.insert_one(dict(company))
    await db.memberships.insert_one({
        "id": new_id(), "company_id": cid, "user_id": user["user_id"], "email": user.get("email"),
        "name": user.get("name"), "role": "owner", "status": "active", "permissions": None,
        "discount_limit_pct": None, "created_at": now.isoformat(),
    })
    await audit({"user": user, "company_id": cid}, "company.created", "company", cid, after={"name": body.name},
                summary=f"Empresa {body.name} criada (teste de {TRIAL_DAYS} dias)")
    return {"id": cid, "name": body.name}


@router.get("/context")
async def context(ctx: dict = Depends(get_ctx)):
    company = ctx["company"]
    plan = await plan_for(company)
    return {
        "company": {k: company.get(k) for k in ("id", "name", "document", "segment", "phone", "created_at")},
        "role": ctx["member"]["role"],
        "role_label": ROLE_LABELS.get(ctx["member"]["role"], ctx["member"]["role"]),
        "permissions": sorted(ctx["perms"]),
        "modules": {k: module_enabled(company, k) for k in MODULES},
        "settings": {**SETTINGS_DEFAULTS, **(company.get("settings") or {})},
        "subscription": subscription_state(company),
        "plan": {"id": plan.get("id"), "name": plan.get("name"), "price": plan.get("price"),
                 "limits": plan.get("limits", {}), "modules": plan.get("modules", [])},
        "discount_limit_pct": ctx["member"].get("discount_limit_pct"),
    }


@router.patch("/company")
async def update_company(body: CompanyUpdate, ctx: dict = Depends(require_perm("settings.manage"))):
    changes = body.model_dump(exclude_none=True)
    before = {k: ctx["company"].get(k) for k in changes}
    await db.companies.update_one({"id": ctx["company_id"]}, {"$set": changes})
    await audit(ctx, "company.updated", "company", ctx["company_id"], before=before, after=changes,
                summary="Dados da empresa atualizados")
    return {"ok": True}


@router.patch("/company/owner-settings")
async def owner_settings(body: OwnerSettingsUpdate, ctx: dict = Depends(require_perm("settings.owner"))):
    company = ctx["company"]
    sets: dict = {}
    before: dict = {}
    if body.modules:
        plan = await plan_for(company)
        for key, on in body.modules.items():
            if key not in MODULES:
                raise HTTPException(status_code=400, detail=f"Módulo desconhecido: {key}")
            if on and not MODULES[key]["available"]:
                raise HTTPException(status_code=400, detail=f"{MODULES[key]['label']} ainda não está disponível")
            if on and key not in plan.get("modules", []):
                raise HTTPException(status_code=402, detail=f"{MODULES[key]['label']} não está incluído no seu plano")
            before[f"modules.{key}"] = (company.get("modules") or {}).get(key)
            sets[f"modules.{key}"] = on
    for key in ("messaging_block", "default_comm_mode", "stock_auto_deduct", "allow_negative_stock",
                "collection_window_start", "collection_window_end", "skip_sundays_holidays",
                "catalog_enabled", "catalog_slug", "catalog_whatsapp"):
        val = getattr(body, key)
        if val is not None:
            before[f"settings.{key}"] = (company.get("settings") or {}).get(key)
            sets[f"settings.{key}"] = val
    if body.catalog_slug and await db.companies.find_one({"settings.catalog_slug": body.catalog_slug, "id": {"$ne": ctx["company_id"]}}):
        raise HTTPException(status_code=409, detail="Este endereço de catálogo já está em uso")
    if body.catalog_enabled and not (body.catalog_slug or (company.get("settings") or {}).get("catalog_slug")):
        raise HTTPException(status_code=422, detail="Defina o endereço (slug) do catálogo antes de publicá-lo")
    if not sets:
        return {"ok": True}
    try:
        await db.companies.update_one({"id": ctx["company_id"]}, {"$set": sets})
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Este endereço de catálogo já está em uso")
    action = "communication.global_block" if "settings.messaging_block" in sets else "company.owner_settings"
    await audit(ctx, action, "company", ctx["company_id"], before=before, after=sets,
                summary="Configurações do proprietário alteradas")
    return {"ok": True}


@router.get("/integrations")
async def integrations(ctx: dict = Depends(get_ctx)):
    # Only the AI provider is configured (Emergent LLM key); every other provider is genuinely pending.
    return [{**i, "status": "active" if i["key"] == "openai" and os.environ.get("EMERGENT_LLM_KEY") else "pending_config"} for i in INTEGRATIONS]


@router.get("/audit")
async def audit_list(entity: str | None = None, action: str | None = None, entity_id: str | None = None,
                     limit: int = Query(default=100, le=500), ctx: dict = Depends(require_perm("audit.view"))):
    q: dict = {"company_id": ctx["company_id"]}
    if entity:
        q["entity"] = entity
    if action:
        q["action"] = {"$regex": f"^{re.escape(action[:100])}"}
    if entity_id:
        q["entity_id"] = entity_id
    return await db.audit_logs.find(q, {"_id": 0}).sort("created_at", -1).to_list(limit)


@router.get("/lgpd/my-data")
async def my_data(user: dict = Depends(current_user)):
    """Data-subject access: what the platform stores about the signed-in person."""
    memberships = await db.memberships.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(100)
    return {"user": {k: v for k, v in user.items()}, "memberships": memberships}


_ = effective_permissions  # re-exported for routers
