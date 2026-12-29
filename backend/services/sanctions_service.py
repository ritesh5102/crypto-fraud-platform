"""Local curated sanctions & known-exploit address screening."""

from typing import Optional

# Publicly documented OFAC-sanctioned / major exploit addresses for deterministic screening.
_FLAGGED_ADDRESSES: dict[str, dict[str, str]] = {
    "0x098b716b8aaf21512996dc57eb0615e2383e2f96": {
        "label": "Ronin Bridge Exploiter (Lazarus Group)",
        "category": "OFAC Sanctioned / Exploit",
        "source": "US Treasury OFAC SDN",
    },
    "0xa0e1c89ef1a489c9c7de963f1ed54a03721445a4": {
        "label": "Lazarus Group Associated Address",
        "category": "OFAC Sanctioned",
        "source": "US Treasury OFAC SDN",
    },
    "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b": {
        "label": "Tornado Cash Router",
        "category": "Sanctioned Mixer",
        "source": "US Treasury OFAC SDN",
    },
    "0x722122df12d4e14e13ac3b6895a86e84145b6967": {
        "label": "Tornado Cash Proxy",
        "category": "Sanctioned Mixer",
        "source": "US Treasury OFAC SDN",
    },
    "0x59abf3837fa962d6853b4c0a19513aa031fd32b8": {
        "label": "FTX Accounts Drainer",
        "category": "Known Exploit",
        "source": "Public Incident Disclosure",
    },
    "bc1qmxjefnuy06v345v6vhwpwt05dztztmx4g3y7wp": {
        "label": "Flagged Ransomware / OFAC BTC Cluster",
        "category": "OFAC Sanctioned",
        "source": "US Treasury OFAC SDN",
    },
}


def screen_address(address: Optional[str]) -> Optional[dict[str, str]]:
    if not address:
        return None
    norm = address.strip().lower()
    match = _FLAGGED_ADDRESSES.get(norm)
    if not match:
        return None
    return {"address": address.strip(), **match}


def screen_transaction(wallet_from: Optional[str], wallet_to: Optional[str]) -> list[dict[str, str]]:
    hits: list[dict[str, str]] = []
    for role, addr in (("sender", wallet_from), ("recipient", wallet_to)):
        match = screen_address(addr)
        if match:
            hits.append({"role": role, **match})
    return hits


def list_flagged_count() -> int:
    return len(_FLAGGED_ADDRESSES)
