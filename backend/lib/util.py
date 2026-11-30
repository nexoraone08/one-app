"""Small shared helpers: ids, timestamps, money rounding."""

import uuid
from datetime import datetime, timezone


def new_id() -> str:
    return str(uuid.uuid4())


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def money(value: float) -> float:
    return round(float(value) + 0.0, 2)
