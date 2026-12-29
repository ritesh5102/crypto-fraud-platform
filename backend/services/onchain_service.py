"""Real on-chain wallet lookup using free public BTC (Mempool.space) and ETH (Blockscout) APIs."""

import json
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from statistics import median
from typing import Any

from services.data_service import fetch_live_price
from utils.helpers import generate_tx_id, utc_now_iso

_ETH_RE = re.compile(r"^0x[a-fA-F0-9]{40}$")
_BTC_RE = re.compile(r"^(bc1[a-zA-HJ-NP-Z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z0-9]{25,34})$")
_TIMEOUT_SEC = 4.0


class OnChainLookupError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def detect_chain(address: str) -> str:
    addr = (address or "").strip()
    if _ETH_RE.match(addr):
        return "ETH"
    if _BTC_RE.match(addr):
        return "BTC"
    raise OnChainLookupError(
        "Unsupported wallet address format. Enter a valid ETH (0x...) or BTC (bc1.../1.../3...) address.",
        status_code=400,
    )


def _http_get_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "CryptoFraudIntel/1.0", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=_TIMEOUT_SEC) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise OnChainLookupError(f"Upstream explorer returned HTTP {exc.code}", status_code=502) from exc
    except Exception as exc:
        raise OnChainLookupError(f"Explorer request failed: {exc}", status_code=502) from exc


def _inspect_btc_wallet(address: str) -> dict[str, Any]:
    addr_info = _http_get_json(f"https://mempool.space/api/address/{address}")
    txs = _http_get_json(f"https://mempool.space/api/address/{address}/txs")
    if not isinstance(txs, list):
        txs = []

    chain_stats = addr_info.get("chain_stats") or {}
    mempool_stats = addr_info.get("mempool_stats") or {}
    total_txs = int(chain_stats.get("tx_count", 0)) + int(mempool_stats.get("tx_count", 0))
    funded_sats = int(chain_stats.get("funded_txo_sum", 0)) - int(chain_stats.get("spent_txo_sum", 0))
    balance_btc = round(max(funded_sats, 0) / 1e8, 6)

    btc_price = float(fetch_live_price("BTC/USDT").get("price") or 67500.0)
    now_ts = datetime.now(timezone.utc).timestamp()

    timestamps: list[float] = []
    receivers: set[str] = set()
    recent_amounts_usd: list[float] = []
    counterparty_edges: list[tuple[str, str, float, str]] = []

    for tx in txs[:25]:
        status = tx.get("status") or {}
        bt = status.get("block_time")
        if bt:
            timestamps.append(float(bt))
        vouts = tx.get("vout") or []
        out_sats = 0
        for v in vouts:
            rec_addr = v.get("scriptpubkey_address")
            val = int(v.get("value", 0))
            if rec_addr and rec_addr != address:
                receivers.add(rec_addr)
                out_sats += val
                if len(counterparty_edges) < 10:
                    usd_v = round((val / 1e8) * btc_price, 2)
                    if usd_v > 0:
                        counterparty_edges.append((address, rec_addr, usd_v, tx.get("txid", generate_tx_id())))
        if out_sats == 0:
            out_sats = sum(int(v.get("value", 0)) for v in vouts)
        recent_amounts_usd.append((out_sats / 1e8) * btc_price)

    return _build_wallet_payload(
        address=address,
        chain="BTC",
        explorer="mempool.space",
        total_txs=total_txs,
        balance_native=balance_btc,
        timestamps=timestamps,
        now_ts=now_ts,
        receivers=receivers,
        recent_amounts_usd=recent_amounts_usd,
        counterparty_edges=counterparty_edges,
    )


def _inspect_eth_wallet(address: str) -> dict[str, Any]:
    addr_info = _http_get_json(f"https://eth.blockscout.com/api/v2/addresses/{address}")
    tx_resp = _http_get_json(f"https://eth.blockscout.com/api/v2/addresses/{address}/transactions")
    txs = tx_resp.get("items") if isinstance(tx_resp, dict) else []
    if not isinstance(txs, list):
        txs = []

    raw_balance = float(addr_info.get("coin_balance") or 0)
    balance_eth = round(raw_balance / 1e18, 6)
    tx_count_raw = addr_info.get("transactions_count")
    total_txs = int(tx_count_raw) if tx_count_raw is not None else len(txs)

    eth_price = float(fetch_live_price("ETH/USDT").get("price") or 3200.0)
    now_ts = datetime.now(timezone.utc).timestamp()

    timestamps: list[float] = []
    receivers: set[str] = set()
    recent_amounts_usd: list[float] = []
    counterparty_edges: list[tuple[str, str, float, str]] = []

    for tx in txs[:25]:
        ts_str = tx.get("timestamp")
        if ts_str:
            try:
                timestamps.append(datetime.fromisoformat(ts_str.replace("Z", "+00:00")).timestamp())
            except ValueError:
                pass
        val_eth = float(tx.get("value") or 0) / 1e18
        usd_v = val_eth * eth_price
        recent_amounts_usd.append(usd_v)
        to_obj = tx.get("to") or {}
        to_hash = to_obj.get("hash") if isinstance(to_obj, dict) else None
        if to_hash and to_hash.lower() != address.lower():
            receivers.add(to_hash)
            if len(counterparty_edges) < 10 and usd_v > 0:
                counterparty_edges.append((address, to_hash, round(usd_v, 2), tx.get("hash", generate_tx_id())))

    return _build_wallet_payload(
        address=address,
        chain="ETH",
        explorer="eth.blockscout.com",
        total_txs=total_txs,
        balance_native=balance_eth,
        timestamps=timestamps,
        now_ts=now_ts,
        receivers=receivers,
        recent_amounts_usd=recent_amounts_usd,
        counterparty_edges=counterparty_edges,
    )


def _build_wallet_payload(
    address: str,
    chain: str,
    explorer: str,
    total_txs: int,
    balance_native: float,
    timestamps: list[float],
    now_ts: float,
    receivers: set[str],
    recent_amounts_usd: list[float],
    counterparty_edges: list[tuple[str, str, float, str]],
) -> dict[str, Any]:
    sorted_ts = sorted(timestamps, reverse=True)
    if sorted_ts:
        oldest_ts = sorted_ts[-1]
        wallet_age_days = max(round((now_ts - oldest_ts) / 86400.0, 2), 0.1)
        span_hours = max((sorted_ts[0] - oldest_ts) / 3600.0, 1.0)
        frequency = round(len(sorted_ts) / span_hours, 2)
        gaps = [max((sorted_ts[i] - sorted_ts[i + 1]) / 3600.0, 0.01) for i in range(len(sorted_ts) - 1)]
        time_gap_hours = round(median(gaps), 4) if gaps else 24.0
    else:
        wallet_age_days = 0.5
        frequency = 1.0
        time_gap_hours = 24.0

    positive_vals = [v for v in recent_amounts_usd if v > 0]
    amount_usd = round(max(positive_vals[0] if positive_vals else 100.0, 1.0), 2)
    top_recipient = next(iter(receivers), "0x" + "0" * 40 if chain == "ETH" else "unknown_recipient")

    tx_input = {
        "transaction_id": f"onchain_{generate_tx_id()}",
        "wallet_from": address,
        "wallet_to": top_recipient,
        "amount": amount_usd,
        "symbol": chain,
        "frequency": frequency,
        "wallet_age_days": wallet_age_days,
        "num_receivers": max(len(receivers), 1),
        "time_gap_hours": time_gap_hours,
        "timestamp": utc_now_iso(),
        "is_simulated": False,
        "data_origin": "onchain_live",
    }

    return {
        "tx": tx_input,
        "onchain_summary": {
            "address": address,
            "chain": chain,
            "explorer": explorer,
            "total_transactions": total_txs,
            "sampled_transactions": len(sorted_ts),
            "balance_native": balance_native,
            "unique_recipients_sampled": len(receivers),
            "wallet_age_days_sampled": wallet_age_days,
        },
        "counterparty_edges": counterparty_edges,
    }


def fetch_wallet_features(address: str) -> dict[str, Any]:
    chain = detect_chain(address)
    if chain == "BTC":
        return _inspect_btc_wallet(address.strip())
    return _inspect_eth_wallet(address.strip())
