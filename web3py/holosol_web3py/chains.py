"""Holosol SuperRPC 14-chain registry (13 EVM chains + Solana Mainnet) and URL builders."""

from __future__ import annotations

from dataclasses import dataclass
import os
from typing import Dict, Mapping, Optional, Tuple, Union
from urllib.parse import urlparse

HOLOSOL_BASE_URL = "https://holosol.xyz"
HOLOSOL_SOLANA_RPC_URL = "https://rpc.holosol.xyz"
HOLOSOL_FALLBACK_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com"
HOLOSOL_TRIAL_KEY_URL = "https://holosol.xyz/api/trial-key"
HOLOSOL_AI_API_BASE = "https://aichat.fyi/v1"
SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"


@dataclass(frozen=True)
class ChainSpec:
    slug: str
    name: str
    family: str  # "evm" or "solana"
    caip2: str
    chain_id: Optional[int]
    chain_id_hex: Optional[str]
    rpc_path: str
    free_probe_method: str
    max_logs_range: Optional[int] = None

    def rpc_url(self, base_url: str = HOLOSOL_BASE_URL) -> str:
        root = base_url.rstrip("/")
        if self.family == "solana" and root == HOLOSOL_BASE_URL:
            return HOLOSOL_SOLANA_RPC_URL
        return f"{root}{self.rpc_path}"

    def session_url(self, session_token: str, base_url: str = HOLOSOL_BASE_URL) -> str:
        token = _validate_session_token(session_token)
        root = base_url.rstrip("/")
        if self.family == "solana":
            return f"{root}/s/{token}"
        return f"{root}/s/{token}/evm/{self.slug}"


SOLANA_CHAIN = ChainSpec(
    slug="solana",
    name="Solana Mainnet",
    family="solana",
    caip2=SOLANA_MAINNET_CAIP2,
    chain_id=None,
    chain_id_hex=None,
    rpc_path="/rpc",
    free_probe_method="getVersion",
    max_logs_range=None,
)

HOLOSOL_EVM_CHAINS: Dict[str, ChainSpec] = {
    "ethereum": ChainSpec(
        slug="ethereum",
        name="Ethereum",
        family="evm",
        caip2="eip155:1",
        chain_id=1,
        chain_id_hex="0x1",
        rpc_path="/evm/ethereum",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "base": ChainSpec(
        slug="base",
        name="Base",
        family="evm",
        caip2="eip155:8453",
        chain_id=8453,
        chain_id_hex="0x2105",
        rpc_path="/evm/base",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "arbitrum": ChainSpec(
        slug="arbitrum",
        name="Arbitrum One",
        family="evm",
        caip2="eip155:42161",
        chain_id=42161,
        chain_id_hex="0xa4b1",
        rpc_path="/evm/arbitrum",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "optimism": ChainSpec(
        slug="optimism",
        name="OP Mainnet",
        family="evm",
        caip2="eip155:10",
        chain_id=10,
        chain_id_hex="0xa",
        rpc_path="/evm/optimism",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "polygon": ChainSpec(
        slug="polygon",
        name="Polygon PoS",
        family="evm",
        caip2="eip155:137",
        chain_id=137,
        chain_id_hex="0x89",
        rpc_path="/evm/polygon",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "avalanche": ChainSpec(
        slug="avalanche",
        name="Avalanche C-Chain",
        family="evm",
        caip2="eip155:43114",
        chain_id=43114,
        chain_id_hex="0xa86a",
        rpc_path="/evm/avalanche",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "bnb": ChainSpec(
        slug="bnb",
        name="BNB Chain",
        family="evm",
        caip2="eip155:56",
        chain_id=56,
        chain_id_hex="0x38",
        rpc_path="/evm/bnb",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "monad": ChainSpec(
        slug="monad",
        name="Monad",
        family="evm",
        caip2="eip155:143",
        chain_id=143,
        chain_id_hex="0x8f",
        rpc_path="/evm/monad",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "sei": ChainSpec(
        slug="sei",
        name="Sei EVM",
        family="evm",
        caip2="eip155:1329",
        chain_id=1329,
        chain_id_hex="0x531",
        rpc_path="/evm/sei",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "xlayer": ChainSpec(
        slug="xlayer",
        name="X Layer",
        family="evm",
        caip2="eip155:196",
        chain_id=196,
        chain_id_hex="0xc4",
        rpc_path="/evm/xlayer",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "hyperevm": ChainSpec(
        slug="hyperevm",
        name="HyperEVM",
        family="evm",
        caip2="eip155:999",
        chain_id=999,
        chain_id_hex="0x3e7",
        rpc_path="/evm/hyperevm",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "elysium": ChainSpec(
        slug="elysium",
        name="Elysium",
        family="evm",
        caip2="eip155:99901",
        chain_id=99901,
        chain_id_hex="0x1863d",
        rpc_path="/evm/elysium",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
    "robinhood": ChainSpec(
        slug="robinhood",
        name="Robinhood Chain",
        family="evm",
        caip2="eip155:4663",
        chain_id=4663,
        chain_id_hex="0x1237",
        rpc_path="/evm/robinhood",
        free_probe_method="eth_chainId",
        max_logs_range=500_000,
    ),
}

HOLOSOL_ALL_CHAINS: Dict[str, ChainSpec] = {
    "solana": SOLANA_CHAIN,
    **HOLOSOL_EVM_CHAINS,
}

_EVM_ALIASES: Dict[str, str] = {
    "eth": "ethereum",
    "mainnet": "ethereum",
    "arb": "arbitrum",
    "arbitrum-one": "arbitrum",
    "op": "optimism",
    "op-mainnet": "optimism",
    "matic": "polygon",
    "pol": "polygon",
    "avax": "avalanche",
    "bsc": "bnb",
    "binance": "bnb",
    "x-layer": "xlayer",
    "hyper": "hyperevm",
    "els": "elysium",
    "rh": "robinhood",
}

for _spec in HOLOSOL_EVM_CHAINS.values():
    if _spec.chain_id is not None:
        _EVM_ALIASES[str(_spec.chain_id)] = _spec.slug
    if _spec.chain_id_hex is not None:
        _EVM_ALIASES[_spec.chain_id_hex.lower()] = _spec.slug
    _EVM_ALIASES[_spec.caip2.lower()] = _spec.slug

_SOLANA_ALIASES = {
    "sol",
    "solana",
    "solana-mainnet",
    SOLANA_MAINNET_CAIP2.lower(),
}


def _validate_session_token(token: str) -> str:
    cleaned = str(token or "").strip()
    if not cleaned or "/" in cleaned or ".." in cleaned or any(c.isspace() for c in cleaned):
        raise ValueError("Invalid Holosol session token format")
    return cleaned


def resolve_evm_chain(chain: Union[str, int, ChainSpec]) -> ChainSpec:
    """Resolve any of the 13 Holosol EVM chains by slug, alias, chainId, hex chainId, or CAIP-2."""
    if isinstance(chain, ChainSpec):
        if chain.family != "evm":
            raise ValueError(f"Expected an EVM chain, got '{chain.slug}'")
        return chain
    key = str(chain).strip().lower()
    if key in HOLOSOL_EVM_CHAINS:
        return HOLOSOL_EVM_CHAINS[key]
    mapped = _EVM_ALIASES.get(key)
    if mapped:
        return HOLOSOL_EVM_CHAINS[mapped]
    raise ValueError(
        f"Unknown Holosol EVM chain '{chain}'. Supported: {', '.join(HOLOSOL_EVM_CHAINS)}"
    )


def resolve_chain(chain: Union[str, int, ChainSpec]) -> ChainSpec:
    """Resolve any of the 14 Holosol chains (Solana Mainnet + 13 EVM chains)."""
    if isinstance(chain, ChainSpec):
        return chain
    key = str(chain).strip().lower()
    if key in _SOLANA_ALIASES:
        return SOLANA_CHAIN
    return resolve_evm_chain(chain)


def get_holosol_rpc_url(
    chain: Union[str, int, ChainSpec],
    *,
    base_url: str = HOLOSOL_BASE_URL,
    session_token: Optional[str] = None,
) -> str:
    """Return the Holosol JSON-RPC URL (direct or Zero-SDK /s/<token> URL) for any of the 14 chains."""
    spec = resolve_chain(chain)
    if session_token:
        return spec.session_url(session_token, base_url=base_url)
    return spec.rpc_url(base_url=base_url)


def get_holosol_evm_url(
    chain: Union[str, int, ChainSpec],
    *,
    base_url: str = HOLOSOL_BASE_URL,
    session_token: Optional[str] = None,
) -> str:
    """Return the Holosol EVM JSON-RPC URL (direct or /s/<token>/evm/<chain>) for any of the 13 EVM chains."""
    spec = resolve_evm_chain(chain)
    if session_token:
        return spec.session_url(session_token, base_url=base_url)
    return spec.rpc_url(base_url=base_url)


def get_holosol_api_key(explicit: Optional[str] = None) -> Optional[str]:
    """Read explicit or HOLOSOL_API_KEY env token (strips optional Bearer prefix)."""
    raw = explicit if explicit is not None else os.environ.get("HOLOSOL_API_KEY")
    if not raw:
        return None
    cleaned = str(raw).strip()
    if cleaned.lower().startswith("bearer "):
        cleaned = cleaned[7:].strip()
    return cleaned or None


def resolve_solana_rpc_url(
    explicit: Optional[str] = None,
    *,
    api_key: Optional[str] = None,
    base_url: str = HOLOSOL_BASE_URL,
) -> str:
    """Resolve Solana RPC without network calls: explicit > SOLANA_RPC_URL > HOLOSOL_API_KEY (/s/<key>) > https://rpc.holosol.xyz."""
    if explicit and str(explicit).strip():
        return str(explicit).strip()
    env_rpc = (os.environ.get("SOLANA_RPC_URL") or "").strip()
    if env_rpc:
        return env_rpc
    key = get_holosol_api_key(api_key)
    if key:
        return get_holosol_rpc_url("solana", base_url=base_url, session_token=key)
    return get_holosol_rpc_url("solana", base_url=base_url)


def parse_holosol_endpoint(endpoint_uri: str) -> Tuple[Optional[ChainSpec], Optional[str]]:
    """Inspect a Holosol URL and extract (ChainSpec, session_token) if recognizable."""
    parsed = urlparse(endpoint_uri)
    parts = [p for p in parsed.path.split("/") if p]
    if not parts:
        if (parsed.netloc or "").lower() == "rpc.holosol.xyz":
            return SOLANA_CHAIN, None
        return None, None
    if parts[0] == "rpc":
        return SOLANA_CHAIN, None
    if parts[0] == "evm" and len(parts) >= 2:
        try:
            return resolve_evm_chain(parts[1]), None
        except ValueError:
            return None, None
    if parts[0] == "s" and len(parts) >= 2:
        token = parts[1]
        if len(parts) >= 4 and parts[2] == "evm":
            try:
                return resolve_evm_chain(parts[3]), token
            except ValueError:
                return None, token
        return SOLANA_CHAIN, token
    return None, None


def all_evm_chain_slugs() -> Tuple[str, ...]:
    return tuple(HOLOSOL_EVM_CHAINS.keys())


def all_chain_slugs() -> Tuple[str, ...]:
    return tuple(HOLOSOL_ALL_CHAINS.keys())


def evm_chain_metadata() -> Mapping[str, ChainSpec]:
    return HOLOSOL_EVM_CHAINS
