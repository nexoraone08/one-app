"""Identity + tenant context. Every company-scoped route depends on `require_perm`,
which resolves the caller's active membership server-side and returns `ctx` with
company_id — routers scope every query with ctx["company_id"]; never with request data."""

import os
from datetime import datetime, timezone

import httpx
from fastapi import Depends, HTTPException, Request

from clerk_auth import require_user
from lib.catalog import MODULES, PERMISSION_MODULE, ROLE_PERMISSIONS, ROLES
from lib.db import db
from lib.util import now_iso

ENV = "live" if os.environ.get("CLERK_PUBLISHABLE_KEY", "").startswith("pk_live_") else "preview"


def _admin_emails() -> set[str]:
    return {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}


async def _fetch_clerk_profile(user_id: str) -> dict:
    async with httpx.AsyncClient(timeout=10) as http:
        r = await http.get(
            f"https://api.clerk.com/v1/users/{user_id}",
            headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "nexora-one"},
        )
    r.raise_for_status()
    data = r.json()
    primary_id = data.get("primary_email_address_id")
    emails = data.get("email_addresses") or []
    primary = next((e for e in emails if e.get("id") == primary_id), emails[0] if emails else {})
    name = " ".join(x for x in [data.get("first_name"), data.get("last_name")] if x) or None
    return {
        "email": (primary.get("email_address") or "").lower(),
        "email_verified": (primary.get("verification") or {}).get("status") == "verified",
        "name": name,
        "image_url": data.get("image_url"),
    }


async def current_user(auth: dict = Depends(require_user)) -> dict:
    uid = auth["user_id"]
    user = await db.users.find_one({"user_id": uid}, {"_id": 0})
    if user is None:  # first sign-in: one Clerk lookup, never per request
        profile = await _fetch_clerk_profile(uid)
        await db.users.update_one(
            {"user_id": uid},
            {"$setOnInsert": {"user_id": uid, **profile, "env": ENV, "created_at": now_iso()}},
            upsert=True,
        )
        user = await db.users.find_one({"user_id": uid}, {"_id": 0})
    user["platform_admin"] = bool(user.get("email_verified") and user.get("email") in _admin_emails())
    return user


def require_platform_admin(user: dict = Depends(current_user)) -> dict:
    if not user["platform_admin"]:
        raise HTTPException(status_code=403, detail="Acesso restrito à equipe Nexora")
    return user


def effective_permissions(member: dict) -> set[str]:
    role = member.get("role") if member.get("role") in ROLES else "operator"
    if role == "owner":
        return set(ROLE_PERMISSIONS["owner"])
    custom = member.get("permissions")
    perms = set(custom) if custom is not None else set(ROLE_PERMISSIONS[role])
    return perms - {"settings.owner"}


def subscription_state(company: dict) -> dict:
    sub = company.get("subscription") or {}
    status = sub.get("status", "trialing")
    days_left = None
    if status == "trialing" and sub.get("trial_ends_at"):
        end = datetime.fromisoformat(sub["trial_ends_at"])
        days_left = (end - datetime.now(timezone.utc)).days
        if end < datetime.now(timezone.utc):
            status = "trial_expired"
    return {**sub, "status": status, "trial_days_left": days_left}


async def get_ctx(request: Request, user: dict = Depends(current_user)) -> dict:
    query = {"user_id": user["user_id"], "status": "active"}
    wanted = request.headers.get("x-company-id")
    member = None
    if wanted:
        member = await db.memberships.find_one({**query, "company_id": wanted}, {"_id": 0})
    if member is None:
        member = await db.memberships.find_one(query, {"_id": 0}, sort=[("created_at", 1)])
    if member is None:
        raise HTTPException(status_code=409, detail="no_company")
    company = await db.companies.find_one({"id": member["company_id"]}, {"_id": 0})
    if company is None:
        raise HTTPException(status_code=409, detail="no_company")
    if company.get("status") == "suspended":
        raise HTTPException(status_code=423, detail="Conta da empresa suspensa. Contate o suporte Nexora.")
    return {"user": user, "member": member, "company": company,
            "company_id": company["id"], "perms": effective_permissions(member)}


def module_enabled(company: dict, module: str) -> bool:
    return bool((company.get("modules") or {}).get(module)) and MODULES.get(module, {}).get("available", False)


def require_perm(perm: str):
    async def check(ctx: dict = Depends(get_ctx)) -> dict:
        if perm not in ctx["perms"]:
            raise HTTPException(status_code=403, detail="Você não tem permissão para esta operação")
        module = PERMISSION_MODULE.get(perm)
        if module and not module_enabled(ctx["company"], module):
            raise HTTPException(status_code=403, detail="Módulo desativado para esta empresa")
        return ctx
    return check


async def plan_for(company: dict) -> dict:
    plan_id = (company.get("subscription") or {}).get("plan_id")
    plan = await db.plans.find_one({"id": plan_id}, {"_id": 0})
    return plan or {"limits": {}, "modules": []}


async def enforce_limit(ctx: dict, key: str, current: int) -> None:
    plan = await plan_for(ctx["company"])
    limit = (plan.get("limits") or {}).get(key)
    if limit is not None and current >= limit:
        raise HTTPException(status_code=402, detail=f"Limite do plano {plan.get('name', '')} atingido ({key}: {limit})")
