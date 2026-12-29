"""Composite risk scoring and human-readable explanations."""

from typing import Any, Optional


def compute_risk_score(
    fraud_probability: float,
    anomaly_score: float,
    graph_risk: float,
    sanction_hits: Optional[list[dict[str, str]]] = None,
) -> float:
    score = 0.5 * fraud_probability * 100 + 0.3 * anomaly_score * 100 + 0.2 * graph_risk * 100
    if sanction_hits:
        score = max(score, 90.0)
    return round(min(max(score, 0), 100), 2)


def risk_level(score: float) -> str:
    if score >= 70:
        return "high"
    if score >= 40:
        return "medium"
    return "low"


def build_risk_factors(
    features: dict,
    fraud_probability: float,
    anomaly_score: float,
    graph_risk: float,
    graph_flags: list[str],
    sanction_hits: Optional[list[dict[str, str]]] = None,
) -> list[dict[str, str]]:
    factors: list[dict[str, str]] = []
    for hit in sanction_hits or []:
        factors.append({
            "factor": "Known Flagged / Sanctioned Address",
            "severity": "high",
            "metric": hit.get("category", "Sanctioned"),
            "detail": f"{hit.get('role', 'wallet').capitalize()} matched {hit.get('label')} ({hit.get('source')}).",
        })

    freq = features.get("frequency", 0)
    age = features.get("wallet_age_days", 999)
    recv = features.get("num_receivers", 0)
    gap = features.get("time_gap_hours", 999)
    amount = features.get("amount", 0)

    if freq > 15:
        factors.append({
            "factor": "Transaction Burst",
            "severity": "high" if freq > 35 else "medium",
            "metric": f"{freq:.1f} tx/hr",
            "detail": "Abnormal transaction frequency compared to baseline wallet cadence.",
        })
    if age < 14:
        factors.append({
            "factor": "New Wallet",
            "severity": "high" if age < 3 else "medium",
            "metric": f"{age:.1f} days",
            "detail": "Recently created address with limited historical on-chain reputation.",
        })
    if recv > 5:
        factors.append({
            "factor": "Fan-Out Distribution",
            "severity": "high" if recv > 15 else "medium",
            "metric": f"{int(recv)} recipients",
            "detail": "Funds split across unusually many recipient addresses (layering indicator).",
        })
    if gap < 1:
        factors.append({
            "factor": "Rapid Sequencing",
            "severity": "high" if gap < 0.25 else "medium",
            "metric": f"{gap * 60:.0f} min gap",
            "detail": "Successive transfers executed within a tight automated window.",
        })
    if amount > 50000:
        factors.append({
            "factor": "High Value Transfer",
            "severity": "high" if amount > 100000 else "medium",
            "metric": f"${amount:,.0f}",
            "detail": "Transfer size substantially exceeds typical non-custodial volume.",
        })
    if features.get("is_round_amount", 0) == 1 and amount > 10000:
        factors.append({
            "factor": "Structured Round Amount",
            "severity": "medium",
            "metric": f"${amount:,.0f}",
            "detail": "Exact round-number transfer pattern frequently seen in automated laundering.",
        })
    if anomaly_score > 0.7:
        factors.append({
            "factor": "Isolation Forest Outlier",
            "severity": "high",
            "metric": f"{anomaly_score * 100:.0f}% anomaly",
            "detail": "Unsupervised anomaly model flagged feature vector as statistically rare.",
        })
    if fraud_probability > 0.75:
        factors.append({
            "factor": "Ensemble Classifier Signal",
            "severity": "high",
            "metric": f"{fraud_probability * 100:.0f}% confidence",
            "detail": "Random Forest + XGBoost ensemble strongly matches known fraud patterns.",
        })
    for flag in graph_flags:
        factors.append({
            "factor": "Wallet Network Pattern",
            "severity": "high" if graph_risk >= 0.5 else "medium",
            "metric": f"{graph_risk * 100:.0f}% graph risk",
            "detail": flag,
        })

    if not factors:
        factors.append({
            "factor": "Normal Behavioral Profile",
            "severity": "low",
            "metric": "Within bounds",
            "detail": "Velocity, wallet maturity, and recipient count align with normal activity.",
        })
    return factors[:6]


def build_explanation(
    features: dict,
    fraud_probability: float,
    anomaly_score: float,
    graph_flags: list[str],
    sanction_hits: Optional[list[dict[str, str]]] = None,
) -> list[str]:
    factors = build_risk_factors(features, fraud_probability, anomaly_score, 0.0, graph_flags, sanction_hits)
    return [f"{f['factor']}: {f['detail']}" for f in factors]


def analyze_result(
    tx,
    features,
    fraud_probability,
    anomaly_score,
    is_anomaly,
    graph_risk,
    graph_flags,
    sanction_hits: Optional[list[dict[str, str]]] = None,
) -> dict[str, Any]:
    hits = sanction_hits or []
    risk_score = compute_risk_score(fraud_probability, anomaly_score, graph_risk, hits)
    level = risk_level(risk_score)
    risk_factors = build_risk_factors(features, fraud_probability, anomaly_score, graph_risk, graph_flags, hits)
    is_sim = bool(tx.get("is_simulated", False))
    origin = tx.get("data_origin") or ("simulated" if is_sim else "user_submitted")
    return {
        "transaction_id": tx.get("transaction_id"),
        "wallet_from": tx.get("wallet_from"),
        "wallet_to": tx.get("wallet_to"),
        "amount": float(tx.get("amount", 0)),
        "symbol": tx.get("symbol", "BTC"),
        "risk_score": risk_score,
        "risk_level": level,
        "fraud_probability": round(float(fraud_probability), 4),
        "anomaly_score": round(float(anomaly_score), 4),
        "is_anomaly": bool(is_anomaly),
        "graph_risk": round(float(graph_risk), 4),
        "sanction_hits": hits,
        "explanations": [f"{f['factor']}: {f['detail']}" for f in risk_factors],
        "risk_factors": risk_factors,
        "features": {k: float(v) for k, v in features.items()},
        "timestamp": tx.get("timestamp"),
        "is_simulated": is_sim,
        "data_origin": origin,
    }
