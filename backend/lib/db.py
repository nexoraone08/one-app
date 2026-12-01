"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True),
              IndexModel([("email", ASCENDING)], name="email")],
    "companies": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                  IndexModel([("settings.catalog_slug", ASCENDING)], name="catalog_slug_unique", unique=True,
                             partialFilterExpression={"settings.catalog_slug": {"$type": "string"}}),
                  IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "memberships": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                    IndexModel([("user_id", ASCENDING), ("status", ASCENDING), ("company_id", ASCENDING)], name="user_status_company"),
                    IndexModel([("company_id", ASCENDING), ("email", ASCENDING)], name="company_email"),
                    IndexModel([("email", ASCENDING), ("status", ASCENDING)], name="email_status")],
    "plans": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "clients": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                IndexModel([("company_id", ASCENDING), ("archived", ASCENDING), ("name", ASCENDING)], name="company_archived_name")],
    "products": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                 IndexModel([("company_id", ASCENDING), ("name", ASCENDING)], name="company_name"),
                 IndexModel([("company_id", ASCENDING), ("code", ASCENDING)], name="company_code")],
    "sales": [IndexModel([("id", ASCENDING)], name="id", unique=True),
              IndexModel([("company_id", ASCENDING), ("created_at", DESCENDING)], name="company_created"),
              IndexModel([("company_id", ASCENDING), ("client_id", ASCENDING)], name="company_client"),
              IndexModel([("company_id", ASCENDING), ("date", ASCENDING)], name="company_date"),
              IndexModel([("company_id", ASCENDING), ("idempotency_key", ASCENDING)], name="company_idem", unique=True,
                         partialFilterExpression={"idempotency_key": {"$type": "string"}})],
    "payments": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                 IndexModel([("company_id", ASCENDING), ("sale_id", ASCENDING)], name="company_sale"),
                 IndexModel([("company_id", ASCENDING), ("client_id", ASCENDING)], name="company_client"),
                 IndexModel([("company_id", ASCENDING), ("idempotency_key", ASCENDING)], name="company_idem", unique=True,
                            partialFilterExpression={"idempotency_key": {"$type": "string"}})],
    "stock_movements": [IndexModel([("company_id", ASCENDING), ("product_id", ASCENDING), ("created_at", DESCENDING)], name="company_product"),
                        IndexModel([("company_id", ASCENDING), ("ref", ASCENDING)], name="company_ref")],
    "finance_entries": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                        IndexModel([("company_id", ASCENDING), ("type", ASCENDING), ("due_date", DESCENDING)], name="company_type_due"),
                        IndexModel([("company_id", ASCENDING), ("paid_at", ASCENDING)], name="company_paid")],
    "collection_rules": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                         IndexModel([("company_id", ASCENDING), ("sale_id", ASCENDING), ("status", ASCENDING)], name="company_sale_status"),
                         IndexModel([("status", ASCENDING), ("next_run_date", ASCENDING), ("company_id", ASCENDING)], name="status_next_run")],
    "collection_messages": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                            IndexModel([("rule_id", ASCENDING), ("run_date", ASCENDING)], name="rule_run_unique", unique=True),
                            IndexModel([("company_id", ASCENDING), ("created_at", DESCENDING)], name="company_created"),
                            IndexModel([("company_id", ASCENDING), ("run_date", ASCENDING)], name="company_run"),
                            IndexModel([("company_id", ASCENDING), ("sale_id", ASCENDING), ("status", ASCENDING)], name="company_sale_status")],
    "ai_messages": [IndexModel([("company_id", ASCENDING), ("user_id", ASCENDING), ("kind", ASCENDING), ("created_at", DESCENDING)], name="company_user_kind")],
    "ai_commands": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                    IndexModel([("company_id", ASCENDING), ("created_at", DESCENDING)], name="company_created")],
    "ai_usage": [IndexModel([("company_id", ASCENDING), ("month", ASCENDING)], name="company_month"),
                 IndexModel([("month", ASCENDING)], name="month")],
    "branches": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                 IndexModel([("company_id", ASCENDING), ("kind", ASCENDING)], name="company_kind")],
    "portal_tokens": [IndexModel([("token_hash", ASCENDING)], name="token_hash", unique=True),
                      IndexModel([("company_id", ASCENDING), ("client_id", ASCENDING)], name="company_client")],
    "daily_summaries": [IndexModel([("company_id", ASCENDING), ("date", ASCENDING)], name="company_date", unique=True)],
    "audit_logs": [IndexModel([("company_id", ASCENDING), ("created_at", DESCENDING)], name="company_created"),
                   IndexModel([("company_id", ASCENDING), ("entity", ASCENDING), ("entity_id", ASCENDING)], name="company_entity"),
                   IndexModel([("scope", ASCENDING), ("created_at", DESCENDING)], name="scope_created")],
}


async def ensure_indexes() -> None:
    try:  # superseded by the unique "catalog_slug_unique" index
        await db.companies.drop_index("catalog_slug")
    except Exception:
        pass
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
