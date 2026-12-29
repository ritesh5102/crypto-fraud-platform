"""Live market data (ccxt + CoinGecko fallback) and simulated blockchain transactions."""

import json
import logging
import random
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any

from utils.helpers import generate_tx_id, generate_wallet_id, utc_now_iso

logger = logging.getLogger(__name__)

_ccxt = None
_wallet_pool: list[str] = []
_price_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_history_cache: dict[str, tuple[float, tuple[list[dict], str, bool]]] = {}
_CACHE_TTL_SEC = 20.0

_COINGECKO_IDS = {
    "BTC/USDT": "bitcoin",
    "ETH/USDT": "ethereum",
    "BNB/USDT": "binancecoin",
    "SOL/USDT": "solana",
}

_FALLBACK_PRICES = {
    "BTC/USDT": 67500.0,
    "ETH/USDT": 3200.0,
    "BNB/USDT": 590.0,
    "SOL/USDT": 145.0,
}


def _get_exchange():
    global _ccxt
    if _ccxt is None:
        try:
            import ccxt
            _ccxt = ccxt.binance({"enableRateLimit": True, "timeout": 5000})
        except Exception:
            _ccxt = False
    return _ccxt if _ccxt is not False else None


def _fetch_coingecko_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "CryptoFraudIntel/1.0"})
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _fetch_coingecko_price(symbol: str) -> dict[str, Any] | None:
    cg_id = _COINGECKO_IDS.get(symbol)
    if not cg_id:
        return None
    try:
        url = (
            f"https://api.coingecko.com/api/v3/simple/price"
            f"?ids={cg_id}&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true"
        )
        data = _fetch_coingecko_json(url).get(cg_id)
        if not data or "usd" not in data:
            return None
        price = float(data["usd"])
        change = data.get("usd_24h_change")
        vol = data.get("usd_24h_vol")
        return {
            "symbol": symbol,
            "price": round(price, 2),
            "bid": round(price * 0.9995, 2),
            "ask": round(price * 1.0005, 2),
            "volume_24h": round(float(vol), 2) if vol is not None else None,
            "change_24h": round(float(change), 2) if change is not None else 0.0,
            "high_24h": None,
            "low_24h": None,
            "timestamp": utc_now_iso(),
            "source": "coingecko",
            "is_simulated": False,
        }
    except Exception as exc:
        logger.debug("CoinGecko price fetch failed for %s: %s", symbol, exc)
        return None


def _fetch_coingecko_history(symbol: str, points: int = 24) -> list[dict] | None:
    cg_id = _COINGECKO_IDS.get(symbol)
    if not cg_id:
        return None
    try:
        url = f"https://api.coingecko.com/api/v3/coins/{cg_id}/market_chart?vs_currency=usd&days=1"
        data = _fetch_coingecko_json(url)
        raw_prices = data.get("prices") or []
        if len(raw_prices) < 2:
            return None
        step = max(1, len(raw_prices) // points)
        sampled = raw_prices[::step][-points:]
        history = []
        for idx, (ts_ms, close_val) in enumerate(sampled):
            prev_val = sampled[idx - 1][1] if idx > 0 else close_val
            o, c = round(float(prev_val), 2), round(float(close_val), 2)
            history.append({
                "time": int(ts_ms),
                "open": o,
                "high": round(max(o, c), 2),
                "low": round(min(o, c), 2),
                "close": c,
                "volume": None,
            })
        return history
    except Exception as exc:
        logger.debug("CoinGecko history fetch failed for %s: %s", symbol, exc)
        return None


def fetch_live_price(symbol: str = "BTC/USDT") -> dict[str, Any]:
    now = time.monotonic()
    cached = _price_cache.get(symbol)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return cached[1]

    exchange = _get_exchange()
    if exchange:
        try:
            ticker = exchange.fetch_ticker(symbol)
            result = {
                "symbol": symbol,
                "price": ticker.get("last") or ticker.get("close"),
                "bid": ticker.get("bid"),
                "ask": ticker.get("ask"),
                "volume_24h": ticker.get("quoteVolume"),
                "change_24h": ticker.get("percentage"),
                "high_24h": ticker.get("high"),
                "low_24h": ticker.get("low"),
                "timestamp": utc_now_iso(),
                "source": "binance",
                "is_simulated": False,
            }
            _price_cache[symbol] = (now, result)
            return result
        except Exception as exc:
            logger.debug("Binance ticker fetch failed for %s: %s", symbol, exc)

    cg_price = _fetch_coingecko_price(symbol)
    if cg_price:
        _price_cache[symbol] = (now, cg_price)
        return cg_price

    base = _FALLBACK_PRICES.get(symbol, 1000.0)
    price = round(base * (1 + random.uniform(-0.015, 0.015)), 2)
    fallback = {
        "symbol": symbol,
        "price": price,
        "bid": round(price * 0.999, 2),
        "ask": round(price * 1.001, 2),
        "volume_24h": round(random.uniform(1e8, 5e8), 2),
        "change_24h": round(random.uniform(-3, 3), 2),
        "high_24h": round(price * 1.03, 2),
        "low_24h": round(price * 0.97, 2),
        "timestamp": utc_now_iso(),
        "source": "simulated_fallback",
        "is_simulated": True,
    }
    _price_cache[symbol] = (now, fallback)
    return fallback


def fetch_price_history_with_meta(symbol: str = "BTC/USDT", points: int = 24) -> tuple[list[dict], str, bool]:
    cache_key = f"{symbol}:{points}"
    now = time.monotonic()
    cached = _history_cache.get(cache_key)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return cached[1]

    exchange = _get_exchange()
    if exchange:
        try:
            ohlcv = exchange.fetch_ohlcv(symbol, timeframe="1h", limit=points)
            rows = [
                {"time": r[0], "open": r[1], "high": r[2], "low": r[3], "close": r[4], "volume": r[5]}
                for r in ohlcv
            ]
            res = (rows, "binance", False)
            _history_cache[cache_key] = (now, res)
            return res
        except Exception as exc:
            logger.debug("Binance OHLCV fetch failed for %s: %s", symbol, exc)

    cg_history = _fetch_coingecko_history(symbol, points)
    if cg_history:
        res = (cg_history, "coingecko", False)
        _history_cache[cache_key] = (now, res)
        return res

    base = fetch_live_price(symbol)["price"]
    history, price, utc_now = [], base, datetime.now(timezone.utc)
    for i in range(points):
        ts = utc_now - timedelta(hours=points - i)
        change = random.uniform(-0.012, 0.012)
        o, c = price, round(price * (1 + change), 2)
        history.append({
            "time": int(ts.timestamp() * 1000),
            "open": o,
            "high": round(max(o, c) * 1.005, 2),
            "low": round(min(o, c) * 0.995, 2),
            "close": c,
            "volume": round(random.uniform(100, 5000), 2),
        })
        price = c
    res = (history, "simulated_fallback", True)
    _history_cache[cache_key] = (now, res)
    return res


def fetch_price_history(symbol: str = "BTC/USDT", points: int = 24) -> list[dict]:
    rows, _, _ = fetch_price_history_with_meta(symbol, points)
    return rows


def _ensure_wallets(n: int = 50) -> list[str]:
    global _wallet_pool
    while len(_wallet_pool) < n:
        _wallet_pool.append(generate_wallet_id())
    return _wallet_pool


def generate_mock_transaction(fraud_bias: float = 0.2) -> dict[str, Any]:
    wallets = _ensure_wallets(50)
    is_fraud = random.random() < fraud_bias
    if is_fraud:
        wf, wt = random.choice(wallets[:10]), random.choice(wallets)
        amount = round(random.uniform(25000, 200000), 2)
        freq = random.uniform(20, 80)
        age = random.uniform(0.5, 10)
        recv = random.randint(8, 30)
        gap = random.uniform(0.05, 0.8)
    else:
        wf, wt = random.choice(wallets), random.choice(wallets)
        amount = round(random.uniform(50, 8000), 2)
        freq = random.uniform(1, 8)
        age = random.uniform(60, 400)
        recv = random.randint(1, 2)
        gap = random.uniform(6, 48)
    return {
        "transaction_id": generate_tx_id(),
        "wallet_from": wf,
        "wallet_to": wt,
        "amount": amount,
        "symbol": random.choice(["BTC", "ETH", "USDT", "BNB"]),
        "frequency": round(freq, 2),
        "wallet_age_days": round(age, 2),
        "num_receivers": recv,
        "time_gap_hours": round(gap, 4),
        "timestamp": utc_now_iso(),
        "block_number": random.randint(18_000_000, 19_000_000),
        "gas_used": random.randint(21000, 150000),
        "is_simulated": True,
        "data_origin": "simulated",
    }


def generate_batch(count: int = 10, fraud_bias: float = 0.25) -> list[dict]:
    return [generate_mock_transaction(fraud_bias) for _ in range(count)]
