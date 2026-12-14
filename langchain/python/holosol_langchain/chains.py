"""All 14 Holosol SuperRPC chain specifications and Zero-SDK /s/<token> URL builders."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple, Union

DEFAULT_HOLOSOL_BASE_URL = "https://holosol.xyz"
DEFAULT_SOLANA_RPC_URL = "https://rpc.holosol.xyz"
FALLBACK_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com"
HOLOSOL_TRIAL_KEY_URL = "https://holosol.xyz/api/trial-key"
DEFAULT_AI_API_BASE = "https://aichat.fyi/v1"
DEFAULT_HOLOSOL_MCP_URL = "https://holosol.xyz/mcp"
DEFAULT_FTL_BASE_URL = "https://ftl.holosol.xyz"

HOLOSOL_TREASURY: Dict[str, str] = {
    "solana_sol": "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
    "solana_usdc_ata": "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
    "solana_usdt_ata": "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn",
    "solana_usdg_ata": "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC",
    "evm_address": "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
}

_SESSION_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")


@dataclass(frozen=True)
class HolosolChainSpec:
    slug: str
    name: str
    family: str  # "solana" | "evm"
    caip2: str
    rpc_path: str
    free_probe_method: str
    uncapped_methods: Tuple[str, ...]
    chain_id: Optional[int] = None
    chain_id_hex: Optional[str] = None
    aliases: Tuple[str, ...] = ()


HOLOSOL_CHAINS: Tuple[HolosolChainSpec, ...] = (
    HolosolChainSpec(
        slug="solana",
        name="Solana Mainnet",
        family="solana",
        caip2="solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        rpc_path="/rpc",
        free_probe_method="getVersion",
        uncapped_methods=(
            "getMultipleAccounts(10k)",
            "getSignatureStatuses(10k)",
            "getSignaturesForAddress(10k)",
            "getBlocks(5M)",
            "batch(500)",
        ),
        aliases=("sol", "mainnet-beta"),
    ),
    HolosolChainSpec(
        slug="base",
        name="Base",
        family="evm",
        caip2="eip155:8453",
        chain_id=8453,
        chain_id_hex="0x2105",
        rpc_path="/evm/base",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("8453",),
    ),
    HolosolChainSpec(
        slug="ethereum",
        name="Ethereum",
        family="evm",
        caip2="eip155:1",
        chain_id=1,
        chain_id_hex="0x1",
        rpc_path="/evm/ethereum",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("eth", "mainnet", "1"),
    ),
    HolosolChainSpec(
        slug="arbitrum",
        name="Arbitrum One",
        family="evm",
        caip2="eip155:42161",
        chain_id=42161,
        chain_id_hex="0xa4b1",
        rpc_path="/evm/arbitrum",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("arb", "42161"),
    ),
    HolosolChainSpec(
        slug="optimism",
        name="OP Mainnet",
        family="evm",
        caip2="eip155:10",
        chain_id=10,
        chain_id_hex="0xa",
        rpc_path="/evm/optimism",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("op", "10"),
    ),
    HolosolChainSpec(
        slug="polygon",
        name="Polygon PoS",
        family="evm",
        caip2="eip155:137",
        chain_id=137,
        chain_id_hex="0x89",
        rpc_path="/evm/polygon",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("matic", "pol", "137"),
    ),
    HolosolChainSpec(
        slug="avalanche",
        name="Avalanche C-Chain",
        family="evm",
        caip2="eip155:43114",
        chain_id=43114,
        chain_id_hex="0xa86a",
        rpc_path="/evm/avalanche",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("avax", "43114"),
    ),
    HolosolChainSpec(
        slug="bnb",
        name="BNB Chain",
        family="evm",
        caip2="eip155:56",
        chain_id=56,
        chain_id_hex="0x38",
        rpc_path="/evm/bnb",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("bsc", "56"),
    ),
    HolosolChainSpec(
        slug="monad",
        name="Monad",
        family="evm",
        caip2="eip155:143",
        chain_id=143,
        chain_id_hex="0x8f",
        rpc_path="/evm/monad",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("143",),
    ),
    HolosolChainSpec(
        slug="sei",
        name="Sei EVM",
        family="evm",
        caip2="eip155:1329",
        chain_id=1329,
        chain_id_hex="0x531",
        rpc_path="/evm/sei",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("1329",),
    ),
    HolosolChainSpec(
        slug="xlayer",
        name="X Layer",
        family="evm",
        caip2="eip155:196",
        chain_id=196,
        chain_id_hex="0xc4",
        rpc_path="/evm/xlayer",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("196",),
    ),
    HolosolChainSpec(
        slug="hyperevm",
        name="HyperEVM",
        family="evm",
        caip2="eip155:999",
        chain_id=999,
        chain_id_hex="0x3e7",
        rpc_path="/evm/hyperevm",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("999",),
    ),
    HolosolChainSpec(
        slug="elysium",
        name="Elysium",
        family="evm",
        caip2="eip155:99901",
        chain_id=99901,
        chain_id_hex="0x1863d",
        rpc_path="/evm/elysium",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("99901",),
    ),
    HolosolChainSpec(
        slug="robinhood",
        name="Robinhood Chain",
        family="evm",
        caip2="eip155:4663",
        chain_id=4663,
        chain_id_hex="0x1237",
        rpc_path="/evm/robinhood",
        free_probe_method="eth_chainId",
        uncapped_methods=("eth_getLogs(500k)",),
        aliases=("4663", "rh"),
    ),
)

HOLOSOL_CHAIN_SLUGS: List[str] = [c.slug for c in HOLOSOL_CHAINS]

_CHAIN_INDEX: Dict[str, HolosolChainSpec] = {}
for _chain in HOLOSOL_CHAINS:
    _CHAIN_INDEX[_chain.slug.lower()] = _chain
    _CHAIN_INDEX[_chain.caip2.lower()] = _chain
    if _chain.chain_id_hex:
        _CHAIN_INDEX[_chain.chain_id_hex.lower()] = _chain
    for _alias in _chain.aliases:
        _CHAIN_INDEX[_alias.lower()] = _chain


def normalize_base_url(base_url: str = DEFAULT_HOLOSOL_BASE_URL) -> str:
    return base_url.rstrip("/")


def validate_session_token(token: str) -> str:
    trimmed = token.strip()
    if not _SESSION_TOKEN_RE.match(trimmed):
        raise ValueError(
            "Invalid Holosol session token format (expected 8-128 URL-safe characters)."
        )
    return trimmed


def resolve_holosol_chain(chain_input: Union[str, int] = "solana") -> HolosolChainSpec:
    normalized = str(chain_input or "solana").strip().lower()
    found = _CHAIN_INDEX.get(normalized)
    if found is None:
        raise ValueError(
            f'Unsupported Holosol chain "{chain_input}". '
            f'Supported 14 chains: {", ".join(HOLOSOL_CHAIN_SLUGS)}'
        )
    return found


def get_holosol_api_key(explicit: Optional[str] = None) -> Optional[str]:
    """Read explicit or HOLOSOL_API_KEY env token (strips optional Bearer prefix)."""
    raw = explicit if explicit is not None else os.environ.get("HOLOSOL_API_KEY")
    if not raw:
        return None
    cleaned = str(raw).strip()
    if cleaned.lower().startswith("bearer "):
        cleaned = cleaned[7:].strip()
    return cleaned or None


def build_holosol_rpc_url(
    chain_input: Union[str, int] = "solana",
    base_url: str = DEFAULT_HOLOSOL_BASE_URL,
    session_token: Optional[str] = None,
) -> str:
    chain = resolve_holosol_chain(chain_input)
    base = normalize_base_url(base_url)
    if session_token:
        token = validate_session_token(session_token)
        if chain.family == "solana":
            return f"{base}/s/{token}"
        return f"{base}/s/{token}/evm/{chain.slug}"
    if chain.family == "solana" and base == DEFAULT_HOLOSOL_BASE_URL:
        return DEFAULT_SOLANA_RPC_URL
    return f"{base}{chain.rpc_path}"


def resolve_solana_rpc_url(
    explicit: Optional[str] = None,
    *,
    api_key: Optional[str] = None,
    base_url: str = DEFAULT_HOLOSOL_BASE_URL,
) -> str:
    """Resolve Solana RPC without network calls: explicit > SOLANA_RPC_URL > HOLOSOL_API_KEY (/s/<key>) > https://rpc.holosol.xyz."""
    if explicit and str(explicit).strip():
        return str(explicit).strip()
    env_rpc = (os.environ.get("SOLANA_RPC_URL") or "").strip()
    if env_rpc:
        return env_rpc
    key = get_holosol_api_key(api_key)
    if key:
        return build_holosol_rpc_url("solana", base_url=base_url, session_token=key)
    return build_holosol_rpc_url("solana", base_url=base_url)


def build_all_session_urls(
    session_token: str,
    base_url: str = DEFAULT_HOLOSOL_BASE_URL,
) -> Dict[str, str]:
    token = validate_session_token(session_token)
    return {
        c.slug: build_holosol_rpc_url(c.slug, base_url=base_url, session_token=token)
        for c in HOLOSOL_CHAINS
    }
