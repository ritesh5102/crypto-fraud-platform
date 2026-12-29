"""Live market data (Coinbase/Kraken/CoinGecko/ccxt) and simulated blockchain transactions."""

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
_provider_cooldown: dict[str, float] = {}

_CACHE_TTL_SEC = 20.0
_PROVIDER_COOLDOWN_SEC = 300.0
_HTTP_TIMEOUT_SEC = 2.5

_COINBASE_PRODUCTS = {
    "BTC/USDT": "BTC-USD",
    "ETH/USDT": "ETH-USD",
    "SOL/USDT": "SOL-USD",
}

_KRAKEN_PAIRS = {
    "BTC/USDT": "XBTUSDT",
    "ETH/USDT": "ETHUSDT",
    "SOL/USDT": "SOLUSDT",
}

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


def _provider_available(name: str) -> bool:
    until = _provider_cooldown.get(name, 0.0)
    return time.monotonic() >= until


def _mark_provider_failed(name: str) -> None:
    _provider_cooldown[name] = time.monotonic() + _PROVIDER_COOLDOWN_SEC


def _fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "CryptoFraudIntel/1.0"})
    with urllib.request.urlopen(req, timeout=_HTTP_TIMEOUT_SEC) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _get_exchange():
    global _ccxt
    if _ccxt is None:
        try:
            import ccxt
            _ccxt = ccxt.binance({"enableRateLimit": True, "timeout": 2500})
        except Exception:
            _ccxt = False
    return _ccxt if _ccxt is not False else None


def _fetch_coinbase_price(symbol: str) -> dict[str, Any] | None:
    product = _COINBASE_PRODUCTS.get(symbol)
    if not product or not _provider_available("coinbase"):
        return None
    try:
        stats = _fetch_json(f"https://api.exchange.coinbase.com/products/{product}/stats")
        last = float(stats["last"])
        open_p = float(stats["open"])
        change = ((last - open_p) / open_p) * 100.0 if open_p else 0.0
        vol = float(stats.get("volume", 0)) * last
        return {
            "symbol": symbol,
            "price": round(last, 2),
            "bid": round(last * 0.9998, 2),
            "ask": round(last * 1.0002, 2),
            "volume_24h": round(vol, 2),
            "change_24h": round(change, 2),
            "high_24h": round(float(stats["high"]), 2),
            "low_24h": round(float(stats["low"]), 2),
            "timestamp": utc_now_iso(),
            "source": "coinbase",
            "is_simulated": False,
        }
    except Exception as exc:
        logger.debug("Coinbase stats failed for %s: %s", symbol, exc)
        _mark_provider_failed("coinbase")
        return None


def _fetch_coinbase_history(symbol: str, points: int = 24) -> list[dict] | None:
    product = _COINBASE_PRODUCTS.get(symbol)
    if not product or not _provider_available("coinbase"):
        return None
    try:
        candles = _fetch_json(
            f"https://api.exchange.coinbase.com/products/{product}/candles?granularity=3600"
        )
        if not isinstance(candles, list) or len(candles) < 2:
            return None
        # Coinbase returns newest-first: [time_sec, low, high, open, close, volume]
        rows = list(reversed(candles[:points]))
        return [
            {
                "time": int(r[0]) * 1000,
                "low": round(float(r[1]), 2),
                "high": round(float(r[2]), 2),
                "open": round(float(r[3]), 2),
                "close": round(float(r[4]), 2),
                "volume": round(float(r[5]), 2),
            }
            for r in rows
        ]
    except Exception as exc:
        logger.debug("Coinbase candles failed for %s: %s", symbol, exc)
        _mark_provider_failed("coinbase")
        return None


def _fetch_kraken_price(symbol: str) -> dict[str, Any] | None:
    pair = _KRAKEN_PAIRS.get(symbol)
    if not pair or not _provider_available("kraken"):
        return None
    try:
        data = _fetch_json(f"https://api.kraken.com/0/public/Ticker?pair={pair}")
        result = data.get("result") or {}
        if not result:
            return None
        t = next(iter(result.values()))
        last = float(t["c"][0])
        open_p = float(t["o"])
        change = ((last - open_p) / open_p) * 100.0 if open_p else 0.0
        return {
            "symbol": symbol,
            "price": round(last, 2),
            "bid": round(float(t["b"][0]), 2),
            "ask": round(float(t["a"][0]), 2),
            "volume_24h": round(float(t["v"][1]) * last, 2),
            "change_24h": round(change, 2),
            "high_24h": round(float(t["h"][1]), 2),
            "low_24h": round(float(t["l"][1]), 2),
            "timestamp": utc_now_iso(),
            "source": "kraken",
            "is_simulated": False,
        }
    except Exception as exc:
        logger.debug("Kraken ticker failed for %s: %s", symbol, exc)
        _mark_provider_failed("kraken")
        return None


def _fetch_kraken_history(symbol: str, points: int = 24) -> list[dict] | None:
    pair = _KRAKEN_PAIRS.get(symbol)
    if not pair or not _provider_available("kraken"):
        return None
    try:
        data = _fetch_json(f"https://api.kraken.com/0/public/OHLC?pair={pair}&interval=60")
        result = data.get("result") or {}
        rows = next((v for k, v in result.items() if k != "last"), None)
        if not rows or len(rows) < 2:
            return None
        return [
            {
                "time": int(r[0]) * 1000,
                "open": round(float(r[1]), 2),
                "high": round(float(r[2]), 2),
                "low": round(float(r[3]), 2),
                "close": round(float(r[4]), 2),
                "volume": round(float(r[6]), 2),
            }
            for r in rows[-points:]
        ]
    except Exception as exc:
        logger.debug("Kraken OHLC failed for %s: %s", symbol, exc)
        _mark_provider_failed("kraken")
        return None


def _fetch_coingecko_price(symbol: str) -> dict[str, Any] | None:
    cg_id = _COINGECKO_IDS.get(symbol)
    if not cg_id or not _provider_available("coingecko"):
        return None
    try:
        url = (
            f"https://api.coingecko.com/api/v3/simple/price"
            f"?ids={cg_id}&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true"
        )
        data = _fetch_json(url).get(cg_id)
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
        _mark_provider_failed("coingecko")
        return None


def _fetch_coingecko_history(symbol: str, points: int = 24) -> list[dict] | None:
    cg_id = _COINGECKO_IDS.get(symbol)
    if not cg_id or not _provider_available("coingecko"):
        return None
    try:
        url = f"https://api.coingecko.com/api/v3/coins/{cg_id}/market_chart?vs_currency=usd&days=1"
        data = _fetch_json(url)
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
        _mark_provider_failed("coingecko")
        return None


def fetch_live_price(symbol: str = "BTC/USDT") -> dict[str, Any]:
    now = time.monotonic()
    cached = _price_cache.get(symbol)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return cached[1]

    for fn in (_fetch_coinbase_price, _fetch_kraken_price, _fetch_coingecko_price):
        res = fn(symbol)
        if res:
            _price_cache[symbol] = (now, res)
            return res

    if _provider_available("binance"):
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
                _mark_provider_failed("binance")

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

    for source_name, fn in (
        ("coinbase", _fetch_coinbase_history),
        ("kraken", _fetch_kraken_history),
        ("coingecko", _fetch_coingecko_history),
    ):
        rows = fn(symbol, points)
        if rows:
            res = (rows, source_name, False)
            _history_cache[cache_key] = (now, res)
            return res

    if _provider_available("binance"):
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
                _mark_provider_failed("binance")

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


def generate_attack_scenario(scenario: str) -> tuple[str, list[dict[str, Any]]]:
    """Generate realistic multi-transaction blockchain attack patterns for live demos."""
    wallets = _ensure_wallets(60)
    key = (scenario or "flash_drain").strip().lower()
    now = utc_now_iso()

    if key == "mixer_layering":
        hub = generate_wallet_id()
        txs = []
        for i in range(6):
            txs.append({
                "transaction_id": f"sim_mix_{generate_tx_id()}",
                "wallet_from": hub,
                "wallet_to": wallets[(i * 3) % len(wallets)],
                "amount": float(50000 + i * 10000),
                "symbol": "ETH",
                "frequency": 48.0,
                "wallet_age_days": 1.2,
                "num_receivers": 18,
                "time_gap_hours": 0.08,
                "timestamp": now,
                "is_simulated": True,
                "data_origin": "simulated_scenario:mixer_layering",
            })
        return "Mixer Fan-Out Layering", txs

    if key == "sybil_ring":
        ring = [generate_wallet_id() for _ in range(5)]
        txs = []
        for i in range(len(ring)):
            for j in range(1, 3):
                txs.append({
                    "transaction_id": f"sim_ring_{generate_tx_id()}",
                    "wallet_from": ring[i],
                    "wallet_to": ring[(i + j) % len(ring)],
                    "amount": float(25000 + i * 5000),
                    "symbol": "USDT",
                    "frequency": 36.0,
                    "wallet_age_days": 3.5,
                    "num_receivers": 10,
                    "time_gap_hours": 0.15,
                    "timestamp": now,
                    "is_simulated": True,
                    "data_origin": "simulated_scenario:sybil_ring",
                })
        return "Coordinated Sybil Wash Ring", txs

    if key == "normal_whale":
        custodian = generate_wallet_id()
        txs = [
            {
                "transaction_id": f"sim_whale_{generate_tx_id()}",
                "wallet_from": custodian,
                "wallet_to": wallets[0],
                "amount": 18500.0,
                "symbol": "BTC",
                "frequency": 1.5,
                "wallet_age_days": 420.0,
                "num_receivers": 1,
                "time_gap_hours": 36.0,
                "timestamp": now,
                "is_simulated": True,
                "data_origin": "simulated_scenario:normal_whale",
            }
        ]
        return "Mature Institutional Transfer (Low Risk)", txs

    # Default: flash_drain
    compromised = generate_wallet_id()
    drainer = "0x59abf3837fa962d6853b4c0a19513aa031fd32b8"
    txs = [
        {
            "transaction_id": f"sim_drain_{generate_tx_id()}",
            "wallet_from": compromised,
            "wallet_to": drainer,
            "amount": 120000.0,
            "symbol": "ETH",
            "frequency": 62.0,
            "wallet_age_days": 2.0,
            "num_receivers": 15,
            "time_gap_hours": 0.04,
            "timestamp": now,
            "is_simulated": True,
            "data_origin": "simulated_scenario:flash_drain",
        }
        for _ in range(3)
    ]
    return "Flash Wallet Drain to Flagged Address", txs
