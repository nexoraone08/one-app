"""Team members, invites, roles, custom permissions and operation limits."""

from fastapi import APIRouter, Depends, HTTPException

from lib.audit import audit
from lib.catalog import OWNER_ONLY, PERMISSIONS, RANK, ROLE_LABELS, ROLE_PERMISSIONS, ROLES
from lib.db import db
from lib.tenancy import effective_permissions, enforce_limit, require_perm
from lib.util import new_id, now_iso
from models.schemas import MemberInvite, MemberUpdate

router = APIRouter()


def _present(m: dict) -> dict:
    return {**m, "role_label": ROLE_LABELS.get(m["role"], m["role"]),
            "effective_permissions": sorted(effective_permissions(m)),
            "custom_permissions": m.get("permissions") is not None}


@router.get("/team")
async def list_team(ctx: dict = Depends(require_perm("team.view"))):
    members = await db.memberships.find({"company_id": ctx["company_id"], "status": {"$ne": "revoked"}},
                                        {"_id": 0}).sort("created_at", 1).to_list(500)
    is_owner = ctx["member"]["role"] == "owner"
    my_rank = RANK[ctx["member"]["role"]]
    assignable = [r for r in ROLES if r != "owner" and (is_owner or RANK[r] < my_rank)]
    return {
        "members": [_present(m) for m in members],
        "assignable_roles": [{"key": r, "label": ROLE_LABELS[r]} for r in assignable],
    }


def _guard_target(ctx: dict, target: dict) -> None:
    if target["role"] == "owner":
        raise HTTPException(status_code=403, detail="O proprietário não pode ser alterado por funcionários")
    if target.get("user_id") and target["user_id"] == ctx["user"]["user_id"]:
        raise HTTPException(status_code=403, detail="Você não pode alterar o próprio acesso")
    if ctx["member"]["role"] != "owner" and RANK[target["role"]] >= RANK[ctx["member"]["role"]]:
        raise HTTPException(status_code=403, detail="Você só pode gerenciar perfis abaixo do seu")


def _guard_role(ctx: dict, role: str) -> None:
    if role not in ROLES or role == "owner":
        raise HTTPException(status_code=400, detail="Perfil inválido")
    if ctx["member"]["role"] != "owner" and RANK[role] >= RANK[ctx["member"]["role"]]:
        raise HTTPException(status_code=403, detail="Você não pode conceder um perfil igual ou superior ao seu")


def _bounded_perms(ctx: dict, role: str) -> list[str] | None:
    """Role defaults, capped to what a non-owner granter holds (None = plain role defaults)."""
    if ctx["member"]["role"] == "owner":
        return None
    defaults = set(ROLE_PERMISSIONS[role]) - {"settings.owner"}
    return None if defaults <= ctx["perms"] else sorted(defaults & ctx["perms"])


def _bounded_discount(ctx: dict, value: float | None) -> float | None:
    mine = ctx["member"].get("discount_limit_pct")
    if ctx["member"]["role"] == "owner" or mine is None:
        return value
    if value is None or value > mine:
        raise HTTPException(status_code=403, detail=f"Você não pode conceder limite de desconto acima do seu ({mine}%)")
    return value


@router.post("/team/invite")
async def invite(body: MemberInvite, ctx: dict = Depends(require_perm("team.manage"))):
    _guard_role(ctx, body.role)
    email = body.email.lower()
    existing = await db.memberships.find_one({"company_id": ctx["company_id"], "email": email,
                                              "status": {"$in": ["invited", "active", "blocked"]}})
    if existing:
        raise HTTPException(status_code=409, detail="Este e-mail já faz parte da equipe")
    count = await db.memberships.count_documents({"company_id": ctx["company_id"], "status": {"$in": ["invited", "active", "blocked"]}})
    await enforce_limit(ctx, "users", count)
    doc = {"id": new_id(), "company_id": ctx["company_id"], "user_id": None, "email": email, "name": body.name,
           "role": body.role, "status": "invited", "permissions": _bounded_perms(ctx, body.role),
           "discount_limit_pct": ctx["member"].get("discount_limit_pct") if ctx["member"]["role"] != "owner" else None,
           "invited_by": ctx["user"]["user_id"], "created_at": now_iso()}
    # A person who already signed in to NEXORA joins immediately.
    known = await db.users.find_one({"email": email, "email_verified": True}, {"_id": 0})
    if known:
        doc.update(user_id=known["user_id"], status="active", name=body.name or known.get("name"))
    await db.memberships.insert_one(dict(doc))
    await audit(ctx, "member.invited", "member", doc["id"], after={"email": email, "role": body.role},
                summary=f"Convite enviado para {email} ({ROLE_LABELS[body.role]})")
    return _present(doc)


@router.patch("/team/{member_id}")
async def update_member(member_id: str, body: MemberUpdate, ctx: dict = Depends(require_perm("team.manage"))):
    target = await db.memberships.find_one({"id": member_id, "company_id": ctx["company_id"],
                                            "status": {"$ne": "revoked"}}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Funcionário não encontrado")
    _guard_target(ctx, target)
    sets: dict = {}
    if body.role:
        _guard_role(ctx, body.role)
        sets["role"] = body.role
        if body.permissions is None and target.get("permissions") is None:
            bounded = _bounded_perms(ctx, body.role)
            if bounded is not None:
                sets["permissions"] = bounded
    if body.status:
        if target["status"] == "invited":
            raise HTTPException(status_code=400, detail="Convite pendente: revogue em vez de bloquear")
        sets["status"] = body.status
    if body.reset_permissions:
        sets["permissions"] = _bounded_perms(ctx, sets.get("role", target["role"]))
    elif body.permissions is not None:
        unknown = set(body.permissions) - set(PERMISSIONS)
        if unknown:
            raise HTTPException(status_code=400, detail=f"Permissões desconhecidas: {', '.join(sorted(unknown))}")
        if set(body.permissions) & OWNER_ONLY:
            raise HTTPException(status_code=403, detail="Permissões exclusivas do proprietário não podem ser concedidas")
        if not set(body.permissions) <= ctx["perms"]:
            raise HTTPException(status_code=403, detail="Você não pode conceder permissões que não possui")
        sets["permissions"] = sorted(set(body.permissions))
    if "discount_limit_pct" in body.model_fields_set:
        sets["discount_limit_pct"] = _bounded_discount(ctx, body.discount_limit_pct)
    if not sets:
        return _present(target)
    before = {k: target.get(k) for k in sets}
    await db.memberships.update_one({"id": member_id, "company_id": ctx["company_id"]}, {"$set": sets})
    await audit(ctx, "member.updated", "member", member_id, before=before, after=sets,
                summary=f"Acesso de {target.get('email')} alterado")
    return _present({**target, **sets})


@router.delete("/team/{member_id}")
async def revoke_member(member_id: str, ctx: dict = Depends(require_perm("team.manage"))):
    target = await db.memberships.find_one({"id": member_id, "company_id": ctx["company_id"],
                                            "status": {"$ne": "revoked"}}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Funcionário não encontrado")
    _guard_target(ctx, target)
    await db.memberships.update_one({"id": member_id}, {"$set": {"status": "revoked", "revoked_at": now_iso()}})
    await audit(ctx, "member.revoked", "member", member_id, before={"status": target["status"]},
                after={"status": "revoked"}, summary=f"Acesso de {target.get('email')} revogado")
    return {"ok": True}
