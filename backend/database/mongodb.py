"""MongoDB connection and collection helpers."""

import logging
import time
from typing import TYPE_CHECKING, Any, Optional

from config import get_settings
from utils.helpers import to_json_safe

if TYPE_CHECKING:
    from pymongo import MongoClient
    from pymongo.collection import Collection
    from pymongo.database import Database

logger = logging.getLogger(__name__)

_client: Optional[Any] = None
_db: Optional[Any] = None
_last_failure_ts: float = 0.0
_last_error: Optional[str] = None
_indexes_ready: bool = False


def get_client() -> "MongoClient":
    global _client
    if _client is None:
        from pymongo import MongoClient
        settings = get_settings()
        _client = MongoClient(
            settings.mongo_uri,
            serverSelectionTimeoutMS=settings.mongo_timeout_ms,
            connectTimeoutMS=settings.mongo_timeout_ms,
            socketTimeoutMS=2000,
        )
    return _client


def get_db() -> "Database":
    global _db
    if _db is None:
        _db = get_client()[get_settings().mongo_db]
    return _db


def get_collection(name: str) -> "Collection":
    return get_db()[name]


def ensure_indexes() -> None:
    """Create MongoDB query indexes once per process without altering existing data."""
    global _indexes_ready
    if _indexes_ready:
        return
    try:
        from pymongo import DESCENDING
        tx_col = get_collection("transactions")
        tx_col.create_index([("timestamp", DESCENDING)])
        tx_col.create_index("risk_level")
        tx_col.create_index("wallet_from")
        alert_col = get_collection("fraud_alerts")
        alert_col.create_index([("timestamp", DESCENDING)])
        alert_col.create_index("risk_level")
        _indexes_ready = True
    except Exception as exc:
        logger.debug("MongoDB index creation skipped: %s", exc)


def ping() -> bool:
    """Check MongoDB availability without blocking repeatedly when offline or in demo mode."""
    global _last_failure_ts, _last_error
    settings = get_settings()
    if settings.demo_mode or not settings.mongo_uri:
        return False

    now = time.monotonic()
    if _last_failure_ts and (now - _last_failure_ts) < settings.mongo_retry_cooldown_sec:
        return False

    try:
        get_client().admin.command("ping")
        _last_failure_ts = 0.0
        _last_error = None
        ensure_indexes()
        return True
    except Exception as exc:
        _last_failure_ts = now
        _last_error = str(exc)
        logger.warning("MongoDB unavailable; using in-memory fallback for %.0fs (%s)",
                       settings.mongo_retry_cooldown_sec, exc)
        return False


def get_storage_status() -> dict[str, Any]:
    """Return explicit persistence mode for health and UI transparency."""
    settings = get_settings()
    if settings.demo_mode:
        return {"mode": "demo", "connected": False, "persistent": False}
    connected = ping()
    return {
        "mode": "mongodb" if connected else "in_memory_fallback",
        "connected": connected,
        "persistent": connected,
        "reason": None if connected else (_last_error or "MongoDB unreachable"),
    }


def insert_transaction(doc: dict[str, Any]) -> str:
    result = get_collection("transactions").insert_one(doc)
    return str(result.inserted_id)


def insert_alert(doc: dict[str, Any]) -> str:
    result = get_collection("fraud_alerts").insert_one(doc)
    return str(result.inserted_id)


def get_transactions(limit: int = 100, risk_filter: Optional[str] = None) -> list[dict]:
    query: dict = {}
    if risk_filter in ("high", "medium", "low"):
        query["risk_level"] = risk_filter

    cursor = (
        get_collection("transactions")
        .find(query, {"_id": 0})
        .sort("timestamp", -1)
        .limit(limit)
    )
    return [to_json_safe(d) for d in cursor]


def get_alerts(limit: int = 50) -> list[dict]:
    cursor = (
        get_collection("fraud_alerts")
        .find({}, {"_id": 0})
        .sort("timestamp", -1)
        .limit(limit)
    )
    return [to_json_safe(d) for d in cursor]
