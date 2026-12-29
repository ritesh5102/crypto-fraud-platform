"""REST API route handlers."""

import csv
import io
import logging
from typing import Optional

# pyrefly: ignore [missing-import]
from fastapi import APIRouter, HTTPException, Query, Request
# pyrefly: ignore [missing-import]
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
# pyrefly: ignore [missing-import]
from slowapi import Limiter
# pyrefly: ignore [missing-import]
from slowapi.util import get_remote_address

from config import get_settings
from database import mongodb
from services.anomaly_detection import AnomalyDetector
from services.data_service import (
    fetch_live_price,
    fetch_price_history_with_meta,
    generate_attack_scenario,
    generate_batch,
)
from services.feature_engineering import extract_features
from services.fraud_model import fraud_model, _generate_synthetic_data
from services.graph_analysis import graph_analyzer
from services.onchain_service import OnChainLookupError, fetch_wallet_features
from services.risk_scoring import analyze_result
from services.sanctions_service import list_flagged_count, screen_transaction
from utils.helpers import generate_tx_id, utc_now_iso

logger = logging.getLogger(__name__)
limiter = Limiter(key_func=get_remote_address)
router = APIRouter(prefix="/api")

_anomaly_detector = AnomalyDetector()
in_memory_tx: list[dict] = []
in_memory_alerts: list[dict] = []


def _init_ml():
    fraud_model.ensure_trained()
    X, _ = _generate_synthetic_data(400)
    _anomaly_detector.fit(X)


def seed_initial_data():
    _init_ml()
    if in_memory_tx:
        return

    # Preserve existing MongoDB data if connected and already populated
    try:
        if mongodb.ping():
            existing_tx = mongodb.get_transactions(limit=100)
            if existing_tx:
                in_memory_tx.extend(existing_tx)
                for tx in reversed(existing_tx):
                    if tx.get("wallet_from") and tx.get("wallet_to"):
                        graph_analyzer.add_transaction(
                            tx["wallet_from"], tx["wallet_to"],
                            float(tx.get("amount", 0)), tx.get("transaction_id", ""),
                        )
                existing_alerts = mongodb.get_alerts(limit=100)
                in_memory_alerts.extend(existing_alerts)
                logger.info("Loaded %d existing transactions from MongoDB", len(in_memory_tx))
                return
    except Exception as exc:
        logger.debug("Skipping MongoDB preload: %s", exc)

    for tx in generate_batch(20, fraud_bias=0.3):
        analyze_transaction(tx)
    logger.info("Seeded %d simulated transactions", len(in_memory_tx))


def _store_tx(record: dict) -> None:
    in_memory_tx.insert(0, record)
    if len(in_memory_tx) > 500:
        in_memory_tx.pop()
    try:
        if mongodb.ping():
            mongodb.insert_transaction(dict(record))
    except Exception as e:
        logger.debug("MongoDB insert skipped: %s", e)


def _store_alert(alert: dict) -> None:
    in_memory_alerts.insert(0, alert)
    if len(in_memory_alerts) > 200:
        in_memory_alerts.pop()
    try:
        if mongodb.ping():
            mongodb.insert_alert(dict(alert))
    except Exception:
        pass


def analyze_transaction(tx: dict) -> dict:
    features = extract_features(tx)
    feat_arr, feat_dict = features.to_array(), features.to_dict()
    fraud_prob = fraud_model.predict_proba(feat_arr)
    anomaly_score, is_anomaly = _anomaly_detector.predict_score(feat_arr)
    graph_analyzer.add_transaction(tx["wallet_from"], tx["wallet_to"], float(tx["amount"]), tx["transaction_id"])
    graph_risk, graph_flags = graph_analyzer.wallet_risk(tx["wallet_from"])
    sanction_hits = screen_transaction(tx.get("wallet_from"), tx.get("wallet_to"))
    result = analyze_result(
        tx, feat_dict, fraud_prob, anomaly_score, is_anomaly, graph_risk, graph_flags, sanction_hits
    )
    record = {**tx, **result}
    _store_tx(record)
    if result["risk_level"] in ("high", "medium") and result["risk_score"] >= 40:
        alert = {
            "alert_id": f"alert_{tx['transaction_id']}",
            "transaction_id": tx["transaction_id"],
            "risk_score": result["risk_score"],
            "risk_level": result["risk_level"],
            "message": result["explanations"][0] if result["explanations"] else "Suspicious activity",
            "explanations": result["explanations"],
            "wallet_from": tx["wallet_from"],
            "wallet_to": tx["wallet_to"],
            "amount": tx["amount"],
            "symbol": tx.get("symbol", "BTC"),
            "timestamp": utc_now_iso(),
            "is_simulated": record.get("is_simulated", False),
            "data_origin": record.get("data_origin", "simulated"),
        }
        _store_alert(alert)
        record["alert"] = alert
    return record


class AnalyzeRequest(BaseModel):
    transaction_id: Optional[str] = None
    wallet_from: Optional[str] = None
    wallet_to: Optional[str] = None
    amount: float = Field(..., gt=0)
    symbol: str = "BTC"
    frequency: float = 1.0
    wallet_age_days: float = 30.0
    num_receivers: int = 1
    time_gap_hours: float = 24.0


class WalletAnalyzeRequest(BaseModel):
    address: str = Field(..., min_length=10, max_length=100)


class ScenarioRequest(BaseModel):
    scenario: str = Field("flash_drain", pattern="^(flash_drain|mixer_layering|sybil_ring|normal_whale)$")


def _filter_transactions(
    items: list[dict],
    risk: Optional[str] = None,
    symbol: Optional[str] = None,
    search: Optional[str] = None,
) -> list[dict]:
    filtered = items
    if risk in ("high", "medium", "low"):
        filtered = [t for t in filtered if t.get("risk_level") == risk]
    if symbol:
        sym_upper = symbol.strip().upper()
        filtered = [t for t in filtered if str(t.get("symbol", "")).upper() == sym_upper]
    if search:
        q = search.strip().lower()
        filtered = [
            t for t in filtered
            if q in str(t.get("transaction_id", "")).lower()
            or q in str(t.get("wallet_from", "")).lower()
            or q in str(t.get("wallet_to", "")).lower()
            or any(q in str(exp).lower() for exp in t.get("explanations", []))
        ]
    return filtered


@router.get("/health")
async def health():
    settings = get_settings()
    storage = mongodb.get_storage_status()
    return {
        "status": "ok",
        "mongodb": storage["connected"],
        "storage": storage,
        "demo_mode": settings.demo_mode,
        "transactions_cached": len(in_memory_tx),
        "alerts_cached": len(in_memory_alerts),
        "sanctions_watchlist_count": list_flagged_count(),
        "environment": settings.environment,
        "timestamp": utc_now_iso(),
    }


@router.get("/live-price")
@limiter.limit("60/minute")
async def live_price(request: Request, symbol: str = Query("BTC/USDT")):
    current = fetch_live_price(symbol)
    history, history_source, history_simulated = fetch_price_history_with_meta(symbol, 24)
    return {
        "current": current,
        "history": history,
        "history_source": history_source,
        "history_is_simulated": history_simulated,
    }


@router.get("/transactions")
async def transactions(
    limit: int = Query(50, ge=1, le=200),
    risk: Optional[str] = Query(None),
    symbol: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    source = "in_memory"
    items = in_memory_tx
    try:
        if mongodb.ping():
            data = mongodb.get_transactions(max(limit, 200), risk)
            if data:
                items = data
                source = "mongodb"
    except Exception:
        pass
    filtered = _filter_transactions(items, risk=risk, symbol=symbol, search=search)
    return {
        "transactions": filtered[:limit],
        "count": len(filtered[:limit]),
        "total_matched": len(filtered),
        "source": source,
    }


@router.post("/analyze")
@limiter.limit("30/minute")
async def analyze(request: Request, body: AnalyzeRequest):
    tx = {
        "transaction_id": body.transaction_id or generate_tx_id(),
        "wallet_from": body.wallet_from or "0x" + "a" * 40,
        "wallet_to": body.wallet_to or "0x" + "b" * 40,
        "amount": body.amount,
        "symbol": body.symbol,
        "frequency": body.frequency,
        "wallet_age_days": body.wallet_age_days,
        "num_receivers": body.num_receivers,
        "time_gap_hours": body.time_gap_hours,
        "timestamp": utc_now_iso(),
        "is_simulated": False,
        "data_origin": "user_submitted",
    }
    return analyze_transaction(tx)


@router.post("/analyze/wallet")
@limiter.limit("20/minute")
async def analyze_wallet(request: Request, body: WalletAnalyzeRequest):
    try:
        payload = fetch_wallet_features(body.address)
    except OnChainLookupError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    for wf, wt, amt, txid in payload.get("counterparty_edges", []):
        graph_analyzer.add_transaction(wf, wt, amt, txid)

    record = analyze_transaction(payload["tx"])
    return {**record, "onchain_summary": payload["onchain_summary"]}


@router.post("/analyze/batch")
async def analyze_batch(count: int = Query(5, ge=1, le=20)):
    results = [analyze_transaction(tx) for tx in generate_batch(count)]
    return {"analyzed": len(results), "is_simulated": True, "transactions": results}


@router.post("/simulate/scenario")
@limiter.limit("30/minute")
async def simulate_scenario(request: Request, body: ScenarioRequest):
    from api.websocket import ws_manager
    title, raw_txs = generate_attack_scenario(body.scenario)
    results = [analyze_transaction(tx) for tx in raw_txs]
    alerts_triggered = [r["alert"] for r in results if r.get("alert")]
    if alerts_triggered:
        await ws_manager.broadcast({"type": "fraud_alert", "data": alerts_triggered[0]})
    return {
        "scenario": body.scenario,
        "title": title,
        "analyzed": len(results),
        "alerts_triggered": len(alerts_triggered),
        "is_simulated": True,
        "transactions": results,
    }


@router.get("/fraud-alerts")
async def fraud_alerts(
    limit: int = Query(30, ge=1, le=100),
    risk: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    items = in_memory_alerts
    try:
        if mongodb.ping():
            data = mongodb.get_alerts(max(limit, 100))
            if data:
                items = data
    except Exception:
        pass
    if risk in ("high", "medium", "low"):
        items = [a for a in items if a.get("risk_level") == risk]
    if search:
        q = search.strip().lower()
        items = [
            a for a in items
            if q in str(a.get("alert_id", "")).lower()
            or q in str(a.get("transaction_id", "")).lower()
            or q in str(a.get("wallet_from", "")).lower()
            or q in str(a.get("message", "")).lower()
        ]
    return {"alerts": items[:limit], "count": len(items[:limit]), "total_matched": len(items)}


@router.get("/graph")
async def wallet_graph():
    return graph_analyzer.to_visualization()


@router.get("/model-metrics")
async def model_metrics():
    return {
        **fraud_model.get_metrics(),
        "sanctions_watchlist_count": list_flagged_count(),
    }


@router.get("/analytics")
async def analytics():
    txs = in_memory_tx or []
    if not txs:
        return {"fraud_vs_safe": [], "risk_distribution": [], "avg_risk": 0, "total_transactions": 0}
    fraud = sum(1 for t in txs if t.get("risk_level") == "high")
    medium = sum(1 for t in txs if t.get("risk_level") == "medium")
    safe = len(txs) - fraud - medium
    buckets = {"0-20": 0, "21-40": 0, "41-60": 0, "61-80": 0, "81-100": 0}
    for t in txs:
        s = t.get("risk_score", 0)
        key = "81-100" if s > 80 else "61-80" if s > 60 else "41-60" if s > 40 else "21-40" if s > 20 else "0-20"
        buckets[key] += 1
    return {
        "fraud_vs_safe": [
            {"name": "High Risk", "value": fraud},
            {"name": "Medium Risk", "value": medium},
            {"name": "Low Risk", "value": safe},
        ],
        "risk_distribution": [{"range": k, "count": v} for k, v in buckets.items()],
        "avg_risk": round(sum(t.get("risk_score", 0) for t in txs) / len(txs), 2),
        "total_transactions": len(txs),
        "simulated_transactions": sum(1 for t in txs if t.get("is_simulated", True)),
    }


@router.get("/export/csv")
async def export_csv(
    risk: Optional[str] = None,
    symbol: Optional[str] = None,
    search: Optional[str] = None,
):
    txs = _filter_transactions(in_memory_tx, risk=risk, symbol=symbol, search=search)
    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=[
            "transaction_id", "wallet_from", "wallet_to", "amount", "symbol",
            "risk_score", "risk_level", "fraud_probability", "anomaly_score",
            "graph_risk", "data_origin", "primary_explanation", "timestamp",
        ],
        extrasaction="ignore",
    )
    writer.writeheader()
    for tx in txs:
        row = dict(tx)
        row["primary_explanation"] = (tx.get("explanations") or [""])[0]
        writer.writerow(row)
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=fraud_transactions_report.csv"},
    )


@router.get("/export/alerts-csv")
async def export_alerts_csv(risk: Optional[str] = None):
    alerts = [a for a in in_memory_alerts if not risk or a.get("risk_level") == risk]
    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=[
            "alert_id", "transaction_id", "risk_level", "risk_score",
            "wallet_from", "amount", "symbol", "message", "data_origin", "timestamp",
        ],
        extrasaction="ignore",
    )
    writer.writeheader()
    writer.writerows(alerts)
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=fraud_alerts_history.csv"},
    )
