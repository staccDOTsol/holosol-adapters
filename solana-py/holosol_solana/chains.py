"""14-chain registry and URL builders for Holosol SuperRPC (direct + Zero-SDK /s/<token>)."""

from __future__ import annotations

from dataclasses import dataclass
import os
from typing import Dict, Mapping, Optional, Tuple, Union

HOLOSOL_BASE_URL = "https://holosol.xyz"
HOLOSOL_RPC_URL = "https://rpc.holosol.xyz"
HOLOSOL_FALLBACK_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com"
HOLOSOL_TRIAL_KEY_URL = "https://holosol.xyz/api/trial-key"
HOLOSOL_AI_API_BASE = "https://aichat.fyi/v1"
HOLOSOL_WS_URL = "wss://rpc.holosol.xyz/ws"
HOLOSOL_GRPC_URL = "https://grpc.holosol.xyz:443"
HOLOSOL_CLAIM_PATH = "/x402/claim"
HOLOSOL_DISCOVERY_URL = "https://holosol.xyz/.well-known/x402.json"

SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
SOLANA_TREASURY = "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv"
SOLANA_USDC_ATA = "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK"
EVM_TREASURY = "0x8A193833B5a78DB53E70e3a4a4f9bbb5975F3FC1"

USDC_SOLANA_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
USDT_SOLANA_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
USDG_SOLANA_MINT = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"
WSOL_MINT = "So11111111111111111111111111111111111111112"

HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS = 10_000
HOLOSOL_MAX_GET_SIGNATURE_STATUSES = 10_000
HOLOSOL_MAX_GET_SIGNATURES_FOR_ADDRESS = 10_000
HOLOSOL_MAX_GET_BLOCKS_SPAN = 5_000_000
HOLOSOL_MAX_BATCH_SIZE = 500
HOLOSOL_MAX_ETH_GET_LOGS_SPAN = 500_000


@dataclass(frozen=True)
class ChainSpec:
    slug: str
    name: str
    family: str  # "solana" or "evm"
    caip2: str
    rpc_path: str
    free_probe_method: str
    chain_id: Optional[int] = None
    chain_id_hex: Optional[str] = None
    native_symbol: str = "ETH"
    claim_assets: Tuple[str, ...] = ("native", "USDC", "USDT", "USDG")


HOLOSOL_CHAINS: Dict[str, ChainSpec] = {
    "solana": ChainSpec(
        slug="solana",
        name="Solana Mainnet",
        family="solana",
        caip2=SOLANA_MAINNET_CAIP2,
        rpc_path="/rpc",
        free_probe_method="getVersion",
        chain_id=None,
        chain_id_hex=None,
        native_symbol="SOL",
        claim_assets=("SOL", "USDC", "USDT", "USDG"),
    ),
    "ethereum": ChainSpec(
        slug="ethereum",
        name="Ethereum",
        family="evm",
        caip2="eip155:1",
        rpc_path="/evm/ethereum",
        free_probe_method="eth_chainId",
        chain_id=1,
        chain_id_hex="0x1",
        native_symbol="ETH",
    ),
    "base": ChainSpec(
        slug="base",
        name="Base",
        family="evm",
        caip2="eip155:8453",
        rpc_path="/evm/base",
        free_probe_method="eth_chainId",
        chain_id=8453,
        chain_id_hex="0x2105",
        native_symbol="ETH",
    ),
    "arbitrum": ChainSpec(
        slug="arbitrum",
        name="Arbitrum One",
        family="evm",
        caip2="eip155:42161",
        rpc_path="/evm/arbitrum",
        free_probe_method="eth_chainId",
        chain_id=42161,
        chain_id_hex="0xa4b1",
        native_symbol="ETH",
    ),
    "optimism": ChainSpec(
        slug="optimism",
        name="OP Mainnet",
        family="evm",
        caip2="eip155:10",
        rpc_path="/evm/optimism",
        free_probe_method="eth_chainId",
        chain_id=10,
        chain_id_hex="0xa",
        native_symbol="ETH",
    ),
    "polygon": ChainSpec(
        slug="polygon",
        name="Polygon PoS",
        family="evm",
        caip2="eip155:137",
        rpc_path="/evm/polygon",
        free_probe_method="eth_chainId",
        chain_id=137,
        chain_id_hex="0x89",
        native_symbol="POL",
    ),
    "avalanche": ChainSpec(
        slug="avalanche",
        name="Avalanche C-Chain",
        family="evm",
        caip2="eip155:43114",
        rpc_path="/evm/avalanche",
        free_probe_method="eth_chainId",
        chain_id=43114,
        chain_id_hex="0xa86a",
        native_symbol="AVAX",
    ),
    "bnb": ChainSpec(
        slug="bnb",
        name="BNB Chain",
        family="evm",
        caip2="eip155:56",
        rpc_path="/evm/bnb",
        free_probe_method="eth_chainId",
        chain_id=56,
        chain_id_hex="0x38",
        native_symbol="BNB",
    ),
    "monad": ChainSpec(
        slug="monad",
        name="Monad",
        family="evm",
        caip2="eip155:143",
        rpc_path="/evm/monad",
        free_probe_method="eth_chainId",
        chain_id=143,
        chain_id_hex="0x8f",
        native_symbol="MON",
    ),
    "sei": ChainSpec(
        slug="sei",
        name="Sei EVM",
        family="evm",
        caip2="eip155:1329",
        rpc_path="/evm/sei",
        free_probe_method="eth_chainId",
        chain_id=1329,
        chain_id_hex="0x531",
        native_symbol="SEI",
    ),
    "xlayer": ChainSpec(
        slug="xlayer",
        name="X Layer",
        family="evm",
        caip2="eip155:196",
        rpc_path="/evm/xlayer",
        free_probe_method="eth_chainId",
        chain_id=196,
        chain_id_hex="0xc4",
        native_symbol="OKB",
    ),
    "hyperevm": ChainSpec(
        slug="hyperevm",
        name="HyperEVM",
        family="evm",
        caip2="eip155:999",
        rpc_path="/evm/hyperevm",
        free_probe_method="eth_chainId",
        chain_id=999,
        chain_id_hex="0x3e7",
        native_symbol="HYPE",
    ),
    "elysium": ChainSpec(
        slug="elysium",
        name="Elysium",
        family="evm",
        caip2="eip155:99901",
        rpc_path="/evm/elysium",
        free_probe_method="eth_chainId",
        chain_id=99901,
        chain_id_hex="0x1863d",
        native_symbol="ELS",
        claim_assets=("ELS", "NOFLOWERS", "USDC", "USDT", "USDG"),
    ),
    "robinhood": ChainSpec(
        slug="robinhood",
        name="Robinhood Chain",
        family="evm",
        caip2="eip155:4663",
        rpc_path="/evm/robinhood",
        free_probe_method="eth_chainId",
        chain_id=4663,
        chain_id_hex="0x1237",
        native_symbol="ETH",
    ),
}

HOLOSOL_EVM_CHAINS: Dict[str, ChainSpec] = {
    slug: spec for slug, spec in HOLOSOL_CHAINS.items() if spec.family == "evm"
}

CHAIN_ALIASES: Dict[str, str] = {
    "sol": "solana",
    "solana-mainnet": "solana",
    "mainnet-beta": "solana",
    SOLANA_MAINNET_CAIP2.lower(): "solana",
    "1": "ethereum",
    "0x1": "ethereum",
    "eth": "ethereum",
    "mainnet": "ethereum",
    "eip155:1": "ethereum",
    "8453": "base",
    "0x2105": "base",
    "eip155:8453": "base",
    "42161": "arbitrum",
    "0xa4b1": "arbitrum",
    "arb": "arbitrum",
    "eip155:42161": "arbitrum",
    "10": "optimism",
    "0xa": "optimism",
    "op": "optimism",
    "eip155:10": "optimism",
    "137": "polygon",
    "0x89": "polygon",
    "matic": "polygon",
    "pol": "polygon",
    "eip155:137": "polygon",
    "43114": "avalanche",
    "0xa86a": "avalanche",
    "avax": "avalanche",
    "eip155:43114": "avalanche",
    "56": "bnb",
    "0x38": "bnb",
    "bsc": "bnb",
    "eip155:56": "bnb",
    "143": "monad",
    "0x8f": "monad",
    "eip155:143": "monad",
    "1329": "sei",
    "0x531": "sei",
    "eip155:1329": "sei",
    "196": "xlayer",
    "0xc4": "xlayer",
    "okx": "xlayer",
    "eip155:196": "xlayer",
    "999": "hyperevm",
    "0x3e7": "hyperevm",
    "hyper": "hyperevm",
    "eip155:999": "hyperevm",
    "99901": "elysium",
    "0x1863d": "elysium",
    "eip155:99901": "elysium",
    "4663": "robinhood",
    "0x1237": "robinhood",
    "rh": "robinhood",
    "eip155:4663": "robinhood",
}


def resolve_chain(chain: Union[str, int, ChainSpec]) -> ChainSpec:
    """Resolve any of the 14 Holosol chain slugs, aliases, chain IDs, or CAIP-2 IDs."""
    if isinstance(chain, ChainSpec):
        return chain
    key = str(chain).strip().lower()
    if key in HOLOSOL_CHAINS:
        return HOLOSOL_CHAINS[key]
    alias = CHAIN_ALIASES.get(key)
    if alias:
        return HOLOSOL_CHAINS[alias]
    supported = ", ".join(HOLOSOL_CHAINS.keys())
    raise ValueError(f"Unknown Holosol chain '{chain}'. Supported chains: {supported}")


def get_holosol_api_key(explicit: Optional[str] = None) -> Optional[str]:
    """Read explicit or HOLOSOL_API_KEY env token (strips optional Bearer prefix)."""
    raw = explicit if explicit is not None else os.environ.get("HOLOSOL_API_KEY")
    if not raw:
        return None
    cleaned = str(raw).strip()
    if cleaned.lower().startswith("bearer "):
        cleaned = cleaned[7:].strip()
    return cleaned or None


def get_rpc_url(
    chain: Union[str, int, ChainSpec] = "solana",
    *,
    base_url: str = HOLOSOL_BASE_URL,
    session_token: Optional[str] = None,
) -> str:
    """Build a direct x402 URL or Zero-SDK /s/<token> URL for any of the 14 Holosol chains."""
    spec = resolve_chain(chain)
    root = base_url.rstrip("/")
    if session_token:
        tok = session_token.strip()
        if not tok:
            raise ValueError("session_token must be non-empty when provided")
        if spec.family == "solana":
            return f"{root}/s/{tok}"
        return f"{root}/s/{tok}/evm/{spec.slug}"
    if spec.family == "solana" and root == HOLOSOL_BASE_URL:
        return HOLOSOL_RPC_URL
    return f"{root}{spec.rpc_path}"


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
        return get_rpc_url("solana", base_url=base_url, session_token=key)
    return get_rpc_url("solana", base_url=base_url)


def get_session_url(
    session_token: str,
    chain: Union[str, int, ChainSpec] = "solana",
    *,
    base_url: str = HOLOSOL_BASE_URL,
) -> str:
    """Build a Zero-SDK plain session URL (/s/<token> or /s/<token>/evm/<chain>)."""
    return get_rpc_url(chain, base_url=base_url, session_token=session_token)


def build_all_session_urls(
    session_token: str,
    *,
    base_url: str = HOLOSOL_BASE_URL,
) -> Mapping[str, str]:
    """Build Zero-SDK plain session URLs for all 14 Holosol chains."""
    return {
        slug: get_session_url(session_token, slug, base_url=base_url)
        for slug in HOLOSOL_CHAINS
    }
