"""Nexora platform admin — separate from each company's own admin. Guarded by
require_platform_admin (verified email listed in ADMIN_EMAIL)."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from lib.audit import audit
from lib.catalog import MODULES
from lib.db import db
from lib.tenancy import require_platform_admin, subscription_state
from models.schemas import AdminCompanyUpdate, PlanUpdate

router = APIRouter(prefix="/admin")


@router.get("/overview")
async def overview(admin: dict = Depends(require_platform_admin)):
    companies = await db.companies.find({}, {"_id": 0, "status": 1, "subscription": 1, "created_at": 1}).to_list(10000)
    plans = {p["id"]: p for p in await db.plans.find({}, {"_id": 0}).to_list(100)}
    states = [subscription_state(c) for c in companies]
    now = datetime.now(timezone.utc)
    month_ago = (now - timedelta(days=30)).isoformat()
    mrr = sum(plans.get(s.get("plan_id"), {}).get("price", 0) for c, s in zip(companies, states)
              if s["status"] == "active" and c.get("status") == "active")
    return {
        "companies_total": len(companies),
        "companies_active": sum(1 for c in companies if c.get("status") == "active"),
        "companies_suspended": sum(1 for c in companies if c.get("status") == "suspended"),
        "companies_cancelled": sum(1 for c in companies if c.get("status") == "cancelled"),
        "trialing": sum(1 for s in states if s["status"] == "trialing"),
        "trial_expired": sum(1 for s in states if s["status"] == "trial_expired"),
        "paying": sum(1 for s in states if s["status"] == "active"),
        "past_due": sum(1 for s in states if s["status"] == "past_due"),
        "mrr": round(mrr, 2),
        "new_companies_30d": sum(1 for c in companies if c.get("created_at", "") >= month_ago),
        "users_total": await db.users.count_documents({}),
        "sales_total": await db.sales.count_documents({}),
        "ai_usage_month": await db.ai_usage.count_documents({"month": now.strftime("%Y-%m")}),
        "messages_month": await db.collection_messages.count_documents({"status": "sent_manual", "created_at": {"$gte": now.strftime("%Y-%m")}}),
        "gateway": "pending_config",
    }


@router.get("/companies")
async def companies(admin: dict = Depends(require_platform_admin)):
    docs = await db.companies.find({}, {"_id": 0, "id": 1, "name": 1, "segment": 1, "status": 1, "created_at": 1, "owner_id": 1, "subscription": 1}
                                   ).sort("created_at", -1).to_list(2000)
    ids = [c["id"] for c in docs]
    owners = {u["user_id"]: u for u in await db.users.find({"user_id": {"$in": [c.get("owner_id") for c in docs]}}, {"_id": 0, "user_id": 1, "email": 1}).to_list(len(docs) or 1)}

    async def counts(coll, extra: dict | None = None) -> dict:
        pipe = [{"$match": {"company_id": {"$in": ids}, **(extra or {})}}, {"$group": {"_id": "$company_id", "n": {"$sum": 1}}}]
        return {r["_id"]: r["n"] async for r in coll.aggregate(pipe)}

    members, clients_n, sales_n = await counts(db.memberships, {"status": "active"}), await counts(db.clients), await counts(db.sales)
    return [{
        "id": c["id"], "name": c["name"], "segment": c.get("segment"), "status": c.get("status", "active"),
        "created_at": c.get("created_at"), "owner_email": owners.get(c.get("owner_id"), {}).get("email"),
        "subscription": subscription_state(c),
        "members": members.get(c["id"], 0), "clients": clients_n.get(c["id"], 0), "sales": sales_n.get(c["id"], 0),
    } for c in docs]


@router.patch("/companies/{company_id}")
async def update_company(company_id: str, body: AdminCompanyUpdate, admin: dict = Depends(require_platform_admin)):
    company = await db.companies.find_one({"id": company_id}, {"_id": 0})
    if not company:
        raise HTTPException(status_code=404, detail="Empresa não encontrada")
    sets: dict = {}
    if body.status:
        sets["status"] = body.status
    if body.plan_id:
        if not await db.plans.find_one({"id": body.plan_id}):
            raise HTTPException(status_code=400, detail="Plano inexistente")
        sets["subscription.plan_id"] = body.plan_id
    if body.subscription_status:
        sets["subscription.status"] = body.subscription_status
    if body.extend_trial_days:
        sub = company.get("subscription") or {}
        base = max(datetime.fromisoformat(sub.get("trial_ends_at")), datetime.now(timezone.utc)) \
            if sub.get("trial_ends_at") else datetime.now(timezone.utc)
        sets["subscription.trial_ends_at"] = (base + timedelta(days=body.extend_trial_days)).isoformat()
        sets["subscription.status"] = "trialing"
    if not sets:
        return {"ok": True}
    before = {"status": company.get("status"), "subscription": company.get("subscription")}
    await db.companies.update_one({"id": company_id}, {"$set": sets})
    await audit({"user": admin}, "platform.company_updated", "company", company_id, before=before,
                after={**sets, "reason": body.reason}, company_id=company_id, scope="platform",
                summary=f"Nexora alterou a conta {company['name']}")
    return {"ok": True}


@router.get("/plans")
async def plans(admin: dict = Depends(require_platform_admin)):
    return await db.plans.find({}, {"_id": 0}).sort("sort", 1).to_list(100)


@router.patch("/plans/{plan_id}")
async def update_plan(plan_id: str, body: PlanUpdate, admin: dict = Depends(require_platform_admin)):
    plan = await db.plans.find_one({"id": plan_id}, {"_id": 0})
    if not plan:
        raise HTTPException(status_code=404, detail="Plano não encontrado")
    changes = body.model_dump(exclude_none=True)
    if "modules" in changes and set(changes["modules"]) - set(MODULES):
        raise HTTPException(status_code=400, detail="Módulo desconhecido")
    if "limits" in changes:
        changes["limits"] = {**plan.get("limits", {}), **changes["limits"]}
    await db.plans.update_one({"id": plan_id}, {"$set": changes})
    await audit({"user": admin}, "platform.plan_updated", "plan", plan_id, before={k: plan.get(k) for k in changes},
                after=changes, scope="platform", summary=f"Plano {plan['name']} alterado")
    return {**plan, **changes}


@router.get("/logs")
async def logs(admin: dict = Depends(require_platform_admin)):
    return await db.audit_logs.find({"scope": "platform"}, {"_id": 0}).sort("created_at", -1).to_list(200)
