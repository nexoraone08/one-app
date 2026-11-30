import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

from lib.catalog import DEFAULT_PLANS  # noqa: E402
from lib.db import client, db, ensure_indexes  # noqa: E402

try:  # launched as `backend.server` (the default)
    from backend.clerk_auth import clerk_router
except ModuleNotFoundError:  # launched from inside backend/ as `server`
    from clerk_auth import clerk_router

from routers import account, admin, ai, branches, clients, public, collections, finance, products, sales, team  # noqa: E402

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


async def seed_plans() -> None:
    # $setOnInsert: defaults only for plans that don't exist; Nexora admins' edits persist.
    for plan in DEFAULT_PLANS:
        await db.plans.update_one({"id": plan["id"]}, {"$setOnInsert": plan}, upsert=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())
    await seed_plans()
    yield
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


app = FastAPI(lifespan=lifespan, title="NEXORA ONE API")
api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"service": "NEXORA ONE", "status": "ok"}


for module in (account, team, clients, products, sales, finance, collections, ai, branches, public, admin):
    api_router.include_router(module.router)

app.include_router(clerk_router)  # /api/clerk/config and /api/__clerk/*

_origins = [o.strip() for o in os.environ.get('CORS_ORIGINS', '*').split(',') if o.strip()]
app.add_middleware(
    CORSMiddleware,
    # The app is served same-origin (/api behind the ingress); credentials are only allowed
    # for explicitly listed origins, never together with a wildcard.
    allow_credentials="*" not in _origins,
    allow_origins=_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include the router in the main app — keep last
app.include_router(api_router)
