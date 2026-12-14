"""Built-in 14-chain catalog, chain normalization, Agent Card parsing, and credit estimator."""

from __future__ import annotations

import math
import os
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple, Union

from .models import (
    AgentCard,
    AuthenticationSpec,
    ChainSpec,
    PricingSpec,
    SkillSpec,
    ZeroSdkSpec,
)

DEFAULT_BASE_URL = "https://holosol.xyz"
DEFAULT_SOLANA_RPC_URL = "https://rpc.holosol.xyz"
FALLBACK_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com"
HOLOSOL_TRIAL_KEY_URL = "https://holosol.xyz/api/trial-key"
DEFAULT_AI_API_BASE = "https://aichat.fyi/v1"
SOLANA_SOL_TREASURY = "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv"
SOLANA_USDC_ATA = "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK"
EVM_TREASURY = "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1"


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
    base_url: str = DEFAULT_BASE_URL,
) -> str:
    """Resolve Solana RPC without network calls: explicit > SOLANA_RPC_URL > HOLOSOL_API_KEY (/s/<key>) > https://rpc.holosol.xyz."""
    if explicit and str(explicit).strip():
        return str(explicit).strip()
    env_rpc = (os.environ.get("SOLANA_RPC_URL") or "").strip()
    if env_rpc:
        return env_rpc
    key = get_holosol_api_key(api_key)
    if key:
        return f"{base_url.rstrip('/')}/s/{key}"
    return DEFAULT_SOLANA_RPC_URL if base_url.rstrip("/") == DEFAULT_BASE_URL else f"{base_url.rstrip('/')}/rpc"


def default_chains(base_url: str = DEFAULT_BASE_URL) -> List[ChainSpec]:
    """Return the complete 14-chain Holosol SuperRPC catalog."""
    base = base_url.rstrip("/")
    return [
        ChainSpec(
            slug="solana",
            name="Solana Mainnet",
            family="solana",
            caip2="solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
            rpc_endpoint=DEFAULT_SOLANA_RPC_URL if base == DEFAULT_BASE_URL else f"{base}/rpc",
            bare_metal_endpoint="https://rpc.holosol.xyz",
            ws_endpoint="wss://rpc.holosol.xyz/ws",
            grpc_endpoint="https://grpc.holosol.xyz:443",
            free_probe_method="getVersion",
            uncapped_methods=[
                "getMultipleAccounts",
                "getSignatureStatuses",
                "getSignaturesForAddress",
                "getBlocks",
                "batch(500)",
            ],
        ),
        ChainSpec(
            slug="base",
            name="Base",
            family="evm",
            caip2="eip155:8453",
            chain_id_hex="0x2105",
            rpc_endpoint=f"{base}/evm/base",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="ethereum",
            name="Ethereum",
            family="evm",
            caip2="eip155:1",
            chain_id_hex="0x1",
            rpc_endpoint=f"{base}/evm/ethereum",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="arbitrum",
            name="Arbitrum One",
            family="evm",
            caip2="eip155:42161",
            chain_id_hex="0xa4b1",
            rpc_endpoint=f"{base}/evm/arbitrum",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="optimism",
            name="OP Mainnet",
            family="evm",
            caip2="eip155:10",
            chain_id_hex="0xa",
            rpc_endpoint=f"{base}/evm/optimism",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="polygon",
            name="Polygon PoS",
            family="evm",
            caip2="eip155:137",
            chain_id_hex="0x89",
            rpc_endpoint=f"{base}/evm/polygon",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="avalanche",
            name="Avalanche C-Chain",
            family="evm",
            caip2="eip155:43114",
            chain_id_hex="0xa86a",
            rpc_endpoint=f"{base}/evm/avalanche",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="bnb",
            name="BNB Chain",
            family="evm",
            caip2="eip155:56",
            chain_id_hex="0x38",
            rpc_endpoint=f"{base}/evm/bnb",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="monad",
            name="Monad",
            family="evm",
            caip2="eip155:143",
            chain_id_hex="0x8f",
            rpc_endpoint=f"{base}/evm/monad",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="sei",
            name="Sei EVM",
            family="evm",
            caip2="eip155:1329",
            chain_id_hex="0x531",
            rpc_endpoint=f"{base}/evm/sei",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="xlayer",
            name="X Layer",
            family="evm",
            caip2="eip155:196",
            chain_id_hex="0xc4",
            rpc_endpoint=f"{base}/evm/xlayer",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="hyperevm",
            name="HyperEVM",
            family="evm",
            caip2="eip155:999",
            chain_id_hex="0x3e7",
            rpc_endpoint=f"{base}/evm/hyperevm",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="elysium",
            name="Elysium",
            family="evm",
            caip2="eip155:99901",
            chain_id_hex="0x1863d",
            rpc_endpoint=f"{base}/evm/elysium",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
        ChainSpec(
            slug="robinhood",
            name="Robinhood Chain",
            family="evm",
            caip2="eip155:4663",
            chain_id_hex="0x1237",
            rpc_endpoint=f"{base}/evm/robinhood",
            free_probe_method="eth_chainId",
            uncapped_methods=["eth_getLogs(500k)"],
        ),
    ]


CHAIN_ALIASES: Dict[str, str] = {
    "sol": "solana",
    "solana-mainnet": "solana",
    "mainnet-beta": "solana",
    "eth": "ethereum",
    "mainnet": "ethereum",
    "ethereum-mainnet": "ethereum",
    "base-mainnet": "base",
    "arb": "arbitrum",
    "arbitrum-one": "arbitrum",
    "op": "optimism",
    "op-mainnet": "optimism",
    "matic": "polygon",
    "pol": "polygon",
    "polygon-pos": "polygon",
    "avax": "avalanche",
    "avalanche-c": "avalanche",
    "bsc": "bnb",
    "bnb-chain": "bnb",
    "mon": "monad",
    "sei-evm": "sei",
    "x-layer": "xlayer",
    "okx": "xlayer",
    "hyper": "hyperevm",
    "hype": "hyperevm",
    "els": "elysium",
    "rh": "robinhood",
    "robinhood-chain": "robinhood",
}


DEFAULT_UNCAPPED_METHODS: Dict[str, Any] = {
    "noArtificialPaidRpsCap": True,
    "getMultipleAccounts": {
        "maxKeys": 10000,
        "upstreamChunkSize": 100,
        "autoChunked": True,
        "pricingModel": "proportional-by-key-count",
        "creditFormula": "1 + ceil(keyCount / 10)",
    },
    "getSignatureStatuses": {
        "maxSignatures": 10000,
        "upstreamChunkSize": 256,
        "autoChunked": True,
        "pricingModel": "proportional-by-signature-count",
        "creditFormula": "1 + ceil(sigCount / 32)",
    },
    "getSignaturesForAddress": {
        "maxLimit": 10000,
        "upstreamPageSize": 1000,
        "autoPaginated": True,
        "pricingModel": "proportional-by-page",
        "creditFormula": "3 * ceil(limit / 1000)",
    },
    "getBlocks": {
        "maxSlotSpan": 5000000,
        "upstreamWindowSlots": 500000,
        "autoSplit": True,
        "pricingModel": "proportional-by-slot-window",
        "creditFormula": "5 * ceil(slotSpan / 500000)",
    },
    "eth_getLogs": {
        "maxBlockSpan": 500000,
        "upstreamChunkBlocks": 5000,
        "autoSplit": True,
        "pricingModel": "proportional-by-block-chunk",
        "creditFormula": "3 * ceil(blockSpan / 5000)",
    },
    "jsonRpcBatch": {
        "maxItems": 500,
        "pricingModel": "sum-of-uncapped-item-credits",
    },
}


def default_zero_sdk(base_url: str = DEFAULT_BASE_URL) -> ZeroSdkSpec:
    base = base_url.rstrip("/")
    return ZeroSdkSpec(
        claim_endpoint=f"{base}/x402/claim",
        session_url_template=f"{base}/s/{{token}}",
        evm_session_url_template=f"{base}/s/{{token}}/evm/{{chain}}",
        free_trial_reads_per_10m=5,
        solana_sol_treasury=SOLANA_SOL_TREASURY,
        solana_usdc_ata=SOLANA_USDC_ATA,
        evm_treasury=EVM_TREASURY,
        accepted_assets=["native", "USDC", "USDT", "USDG", "NOFLOWERS"],
    )


def resolve_chain(
    chain_ref: Union[str, int],
    chains: Optional[Sequence[ChainSpec]] = None,
) -> ChainSpec:
    """Resolve a chain slug, alias, CAIP-2 string, or numeric/hex chain ID to a ChainSpec."""
    catalog = list(chains) if chains is not None else default_chains()
    if isinstance(chain_ref, int):
        for spec in catalog:
            if spec.chain_id_int == chain_ref:
                return spec
        raise ValueError(f"Unsupported Holosol chain ID: {chain_ref}")

    raw = str(chain_ref).strip()
    if not raw:
        raise ValueError("Chain reference must be non-empty")

    lower = raw.lower()
    canonical = CHAIN_ALIASES.get(lower, lower)

    for spec in catalog:
        if spec.slug.lower() == canonical:
            return spec
        if spec.caip2.lower() == lower:
            return spec
        if spec.name.lower() == lower:
            return spec
        if spec.chain_id_hex and spec.chain_id_hex.lower() == lower:
            return spec

    # Try parsing decimal or hex chain ID strings (e.g. "8453", "4663", "0x1237")
    try:
        parsed_id = int(lower, 16) if lower.startswith("0x") else int(lower, 10)
    except ValueError:
        parsed_id = None

    if parsed_id is not None:
        for spec in catalog:
            if spec.chain_id_int == parsed_id:
                return spec

    supported = ", ".join(c.slug for c in catalog)
    raise ValueError(f"Unsupported Holosol chain '{chain_ref}'. Supported chains: {supported}")


def parse_agent_card(
    payload: Dict[str, Any],
    source_url: str,
    fallback_base_url: str = DEFAULT_BASE_URL,
) -> AgentCard:
    """Parse a raw /.well-known/agent-card.json dictionary into a typed AgentCard."""
    if not isinstance(payload, dict):
        raise ValueError("Agent Card payload must be a JSON object")

    base_url = str(payload.get("url") or fallback_base_url).rstrip("/")

    raw_chains = payload.get("chains")
    chains: List[ChainSpec] = []
    if isinstance(raw_chains, list) and raw_chains:
        for item in raw_chains:
            if not isinstance(item, dict) or not item.get("slug"):
                continue
            slug = str(item["slug"]).strip().lower()
            family = str(item.get("family") or ("solana" if slug == "solana" else "evm")).lower()
            default_rpc = f"{base_url}/rpc" if family == "solana" else f"{base_url}/evm/{slug}"
            chains.append(
                ChainSpec(
                    slug=slug,
                    name=str(item.get("name") or slug),
                    family=family,
                    caip2=str(item.get("caip2") or ""),
                    rpc_endpoint=str(item.get("rpcEndpoint") or default_rpc),
                    free_probe_method=str(
                        item.get("freeProbeMethod")
                        or ("getVersion" if family == "solana" else "eth_chainId")
                    ),
                    uncapped_methods=[str(m) for m in item.get("uncappedMethods") or []],
                    chain_id_hex=(
                        str(item["chainIdHex"]) if item.get("chainIdHex") is not None else None
                    ),
                    bare_metal_endpoint=(
                        str(item["bareMetalEndpoint"])
                        if item.get("bareMetalEndpoint") is not None
                        else None
                    ),
                    ws_endpoint=(
                        str(item["wsEndpoint"]) if item.get("wsEndpoint") is not None else None
                    ),
                    grpc_endpoint=(
                        str(item["grpcEndpoint"]) if item.get("grpcEndpoint") is not None else None
                    ),
                )
            )
    if not chains:
        chains = default_chains(base_url)

    skills: List[SkillSpec] = []
    for item in payload.get("skills") or []:
        if not isinstance(item, dict):
            continue
        skills.append(
            SkillSpec(
                id=str(item.get("id") or ""),
                name=str(item.get("name") or ""),
                description=str(item.get("description") or ""),
                tags=[str(t) for t in item.get("tags") or []],
                examples=[str(e) for e in item.get("examples") or []],
            )
        )

    auth_raw = payload.get("authentication") or {}
    authentication = AuthenticationSpec(
        schemes=[str(s) for s in auth_raw.get("schemes") or ["x402-v2", "Bearer"]],
        x402_manifest=auth_raw.get("x402Manifest") or f"{base_url}/.well-known/x402.json",
        x402_alias=auth_raw.get("x402Alias") or f"{base_url}/.well-known/x402",
        mcp_manifest=auth_raw.get("mcpManifest") or f"{base_url}/.well-known/mcp.json",
        accepted_assets=[str(a) for a in auth_raw.get("acceptedAssets") or []],
    )

    pricing_raw = payload.get("livePricing") or {}
    uncapped = dict(DEFAULT_UNCAPPED_METHODS)
    if isinstance(pricing_raw.get("uncappedMethods"), dict):
        uncapped.update(pricing_raw["uncappedMethods"])
    live_pricing = PricingSpec(
        live_usd_per_credit=float(pricing_raw.get("liveUsdPerCredit", 0.00005)),
        effective_cost_per_1k=float(pricing_raw.get("effectiveCostPer1k", 0.1)),
        live_burn_usd_per_hr=(
            float(pricing_raw["liveBurnUsdPerHr"])
            if pricing_raw.get("liveBurnUsdPerHr") is not None
            else None
        ),
        uncapped_methods=uncapped,
    )

    zero_raw = payload.get("zeroSdkPlainUrl") or payload.get("zeroSdk") or {}
    default_z = default_zero_sdk(base_url)
    zero_sdk = ZeroSdkSpec(
        claim_endpoint=str(zero_raw.get("claimEndpoint") or default_z.claim_endpoint),
        session_url_template=str(
            zero_raw.get("sessionUrlTemplate") or default_z.session_url_template
        ),
        evm_session_url_template=str(
            zero_raw.get("evmSessionUrlTemplate") or default_z.evm_session_url_template
        ),
        free_trial_reads_per_10m=int(
            zero_raw.get("freeTrialReadsPer10m", default_z.free_trial_reads_per_10m)
        ),
        solana_sol_treasury=str(
            zero_raw.get("solanaSolTreasury") or default_z.solana_sol_treasury
        ),
        solana_usdc_ata=str(zero_raw.get("solanaUsdcAta") or default_z.solana_usdc_ata),
        evm_treasury=str(zero_raw.get("evmTreasury") or default_z.evm_treasury),
        accepted_assets=[
            str(a) for a in (zero_raw.get("acceptedAssets") or default_z.accepted_assets)
        ],
    )

    return AgentCard(
        name=str(payload.get("name") or "Holosol x402 Multi-Chain RPC Agent"),
        description=str(payload.get("description") or ""),
        url=base_url,
        version=str(payload.get("version") or "2.0.0"),
        provider=dict(payload.get("provider") or {"organization": "Holosol", "url": base_url}),
        documentation_url=payload.get("documentationUrl") or f"{base_url}/llms-full.txt",
        capabilities=dict(payload.get("capabilities") or {}),
        authentication=authentication,
        default_input_modes=[str(m) for m in payload.get("defaultInputModes") or ["application/json"]],
        default_output_modes=[
            str(m) for m in payload.get("defaultOutputModes") or ["application/json"]
        ],
        chains=chains,
        skills=skills,
        live_pricing=live_pricing,
        zero_sdk=zero_sdk,
        source_url=source_url,
        raw=dict(payload),
    )


def _parse_block_number(val: Any) -> Optional[int]:
    if isinstance(val, int):
        return val
    if isinstance(val, str):
        s = val.strip().lower()
        if s.startswith("0x"):
            try:
                return int(s, 16)
            except ValueError:
                return None
        if s.isdigit():
            return int(s, 10)
    return None


def estimate_rpc_credits(
    method: str,
    params: Optional[Any] = None,
    pricing: Optional[PricingSpec] = None,
) -> Dict[str, Any]:
    """Estimate Holosol credits and USD cost for a JSON-RPC method using live Agent Card formulas."""
    spec = pricing or PricingSpec(uncapped_methods=dict(DEFAULT_UNCAPPED_METHODS))
    usd_per_credit = spec.live_usd_per_credit
    p = params if isinstance(params, list) else ([] if params is None else [params])

    credits = 2
    chunks = 1
    formula = "default standard read (2 credits)"

    if method in ("getVersion", "eth_chainId"):
        credits = 0
        formula = "free probe method (0 credits)"
    elif method == "getMultipleAccounts":
        keys = p[0] if p and isinstance(p[0], list) else []
        key_count = len(keys)
        credits = 1 + math.ceil(key_count / 10) if key_count > 0 else 2
        chunks = max(1, math.ceil(key_count / 100)) if key_count > 0 else 1
        formula = "1 + ceil(keyCount / 10)"
    elif method == "getSignatureStatuses":
        sigs = p[0] if p and isinstance(p[0], list) else []
        sig_count = len(sigs)
        credits = 1 + math.ceil(sig_count / 32) if sig_count > 0 else 2
        chunks = max(1, math.ceil(sig_count / 256)) if sig_count > 0 else 1
        formula = "1 + ceil(sigCount / 32)"
    elif method == "getSignaturesForAddress":
        opts = p[1] if len(p) > 1 and isinstance(p[1], dict) else {}
        limit = int(opts.get("limit", 1000))
        chunks = max(1, math.ceil(limit / 1000))
        credits = 3 * chunks
        formula = "3 * ceil(limit / 1000)"
    elif method == "getBlocks":
        start_slot = _parse_block_number(p[0]) if len(p) > 0 else None
        end_slot = _parse_block_number(p[1]) if len(p) > 1 else None
        if start_slot is not None and end_slot is not None and end_slot >= start_slot:
            span = (end_slot - start_slot) + 1
        else:
            span = 500000
        chunks = max(1, math.ceil(span / 500000))
        credits = 5 * chunks
        formula = "5 * ceil(slotSpan / 500000)"
    elif method == "eth_getLogs":
        flt = p[0] if p and isinstance(p[0], dict) else {}
        from_blk = _parse_block_number(flt.get("fromBlock"))
        to_blk = _parse_block_number(flt.get("toBlock"))
        if from_blk is not None and to_blk is not None and to_blk >= from_blk:
            span = (to_blk - from_blk) + 1
        else:
            span = 5000
        chunks = max(1, math.ceil(span / 5000))
        credits = 3 * chunks
        formula = "3 * ceil(blockSpan / 5000)"

    estimated_usd = round(credits * usd_per_credit, 9)
    return {
        "method": method,
        "estimatedCredits": credits,
        "estimatedChunks": chunks,
        "usdPerCredit": usd_per_credit,
        "estimatedUsd": estimated_usd,
        "formula": formula,
    }


def estimate_batch_credits(
    calls: Iterable[Tuple[str, Any]],
    pricing: Optional[PricingSpec] = None,
) -> Dict[str, Any]:
    """Estimate combined credits and USD cost for a JSON-RPC batch."""
    spec = pricing or PricingSpec(uncapped_methods=dict(DEFAULT_UNCAPPED_METHODS))
    items = [estimate_rpc_credits(method, params, spec) for method, params in calls]
    total_credits = sum(item["estimatedCredits"] for item in items)
    return {
        "itemCount": len(items),
        "estimatedCredits": total_credits,
        "usdPerCredit": spec.live_usd_per_credit,
        "estimatedUsd": round(total_credits * spec.live_usd_per_credit, 9),
        "items": items,
    }
