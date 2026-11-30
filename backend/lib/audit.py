"""Append-only audit trail. Never updated or deleted by any route."""

from typing import Any

from lib.db import db
from lib.util import new_id, now_iso


async def audit(ctx: dict | None, action: str, entity: str, entity_id: str | None,
                before: Any = None, after: Any = None, summary: str = "",
                company_id: str | None = None, scope: str = "company") -> None:
    user = (ctx or {}).get("user") or {}
    await db.audit_logs.insert_one({
        "id": new_id(),
        "company_id": company_id or (ctx or {}).get("company_id"),
        "scope": scope,
        "actor_id": user.get("user_id"),
        "actor_name": user.get("name") or user.get("email") or "sistema",
        "action": action,
        "entity": entity,
        "entity_id": entity_id,
        "summary": summary,
        "before": before,
        "after": after,
        "created_at": now_iso(),
    })
