"""Typed data models and exceptions for the Holosol A2A client and agent tools."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


@dataclass(frozen=True)
class ChainSpec:
    """Metadata for one Holosol-supported blockchain."""

    slug: str
    name: str
    family: str  # "solana" | "evm"
    caip2: str
    rpc_endpoint: str
    free_probe_method: str
    uncapped_methods: List[str] = field(default_factory=list)
    chain_id_hex: Optional[str] = None
    bare_metal_endpoint: Optional[str] = None
    ws_endpoint: Optional[str] = None
    grpc_endpoint: Optional[str] = None

    @property
    def chain_id_int(self) -> Optional[int]:
        if not self.chain_id_hex:
            return None
        return int(self.chain_id_hex, 16)

    def to_dict(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {
            "slug": self.slug,
            "name": self.name,
            "family": self.family,
            "caip2": self.caip2,
            "rpcEndpoint": self.rpc_endpoint,
            "freeProbeMethod": self.free_probe_method,
            "uncappedMethods": list(self.uncapped_methods),
        }
        if self.chain_id_hex is not None:
            out["chainIdHex"] = self.chain_id_hex
        if self.bare_metal_endpoint is not None:
            out["bareMetalEndpoint"] = self.bare_metal_endpoint
        if self.ws_endpoint is not None:
            out["wsEndpoint"] = self.ws_endpoint
        if self.grpc_endpoint is not None:
            out["grpcEndpoint"] = self.grpc_endpoint
        return out


@dataclass(frozen=True)
class SkillSpec:
    """One skill advertised in the A2A Agent Card."""

    id: str
    name: str
    description: str
    tags: List[str] = field(default_factory=list)
    examples: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "tags": list(self.tags),
            "examples": list(self.examples),
        }


@dataclass(frozen=True)
class AuthenticationSpec:
    """Authentication and manifest links advertised in the A2A Agent Card."""

    schemes: List[str] = field(default_factory=list)
    x402_manifest: Optional[str] = None
    x402_alias: Optional[str] = None
    mcp_manifest: Optional[str] = None
    accepted_assets: List[str] = field(default_factory=list)


@dataclass(frozen=True)
class ZeroSdkSpec:
    """Zero-SDK plain-URL session specification (/x402/claim -> /s/<token>)."""

    claim_endpoint: str
    session_url_template: str
    evm_session_url_template: str
    free_trial_reads_per_10m: int = 5
    solana_sol_treasury: str = "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv"
    solana_usdc_ata: str = "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK"
    evm_treasury: str = "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1"
    accepted_assets: List[str] = field(
        default_factory=lambda: ["native", "USDC", "USDT", "USDG", "NOFLOWERS"]
    )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "claimEndpoint": self.claim_endpoint,
            "sessionUrlTemplate": self.session_url_template,
            "evmSessionUrlTemplate": self.evm_session_url_template,
            "freeTrialReadsPer10m": self.free_trial_reads_per_10m,
            "solanaSolTreasury": self.solana_sol_treasury,
            "solanaUsdcAta": self.solana_usdc_ata,
            "evmTreasury": self.evm_treasury,
            "acceptedAssets": list(self.accepted_assets),
        }


@dataclass(frozen=True)
class PricingSpec:
    """Live dynamic pricing and uncapped method limits from the Agent Card."""

    live_usd_per_credit: float = 0.00005
    effective_cost_per_1k: float = 0.1
    live_burn_usd_per_hr: Optional[float] = None
    uncapped_methods: Dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class AgentCard:
    """Parsed Holosol A2A Agent Card from /.well-known/agent-card.json."""

    name: str
    description: str
    url: str
    version: str
    provider: Dict[str, Any]
    documentation_url: Optional[str]
    capabilities: Dict[str, Any]
    authentication: AuthenticationSpec
    default_input_modes: List[str]
    default_output_modes: List[str]
    chains: List[ChainSpec]
    skills: List[SkillSpec]
    live_pricing: PricingSpec
    zero_sdk: ZeroSdkSpec
    source_url: str
    raw: Dict[str, Any] = field(default_factory=dict)

    def chain_map(self) -> Dict[str, ChainSpec]:
        return {c.slug.lower(): c for c in self.chains}

    def skill_ids(self) -> List[str]:
        return [s.id for s in self.skills]

    def summary(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "version": self.version,
            "url": self.url,
            "sourceUrl": self.source_url,
            "chainCount": len(self.chains),
            "chains": [c.slug for c in self.chains],
            "skills": self.skill_ids(),
            "authSchemes": list(self.authentication.schemes),
            "x402Manifest": self.authentication.x402_manifest,
            "mcpManifest": self.authentication.mcp_manifest,
            "liveUsdPerCredit": self.live_pricing.live_usd_per_credit,
            "zeroSdk": self.zero_sdk.to_dict(),
        }


@dataclass(frozen=True)
class SessionClaimResult:
    """Result returned by POST /x402/claim for Zero-SDK plain-URL sessions."""

    token: str
    chain: str
    tx_hash: str
    solana_url: str
    evm_url_template: str
    evm_urls: Dict[str, str]
    credits_granted: Optional[float] = None
    credits_remaining: Optional[float] = None
    usd_credited: Optional[float] = None
    asset: Optional[str] = None
    expires_at: Optional[str] = None
    raw: Dict[str, Any] = field(default_factory=dict)

    def url_for_chain(self, chain_slug: str) -> str:
        slug = chain_slug.strip().lower()
        if slug == "solana":
            return self.solana_url
        if slug in self.evm_urls:
            return self.evm_urls[slug]
        return self.evm_url_template.replace("{chain}", slug).replace(":chain", slug)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "token": self.token,
            "chain": self.chain,
            "txHash": self.tx_hash,
            "solanaUrl": self.solana_url,
            "evmUrlTemplate": self.evm_url_template,
            "evmUrls": dict(self.evm_urls),
            "creditsGranted": self.credits_granted,
            "creditsRemaining": self.credits_remaining,
            "usdCredited": self.usd_credited,
            "asset": self.asset,
            "expiresAt": self.expires_at,
        }


@dataclass(frozen=True)
class PaymentRequiredDetails:
    """Parsed x402 v2 402 Payment Required challenge."""

    x402_version: int
    error: str
    resource: Dict[str, Any]
    accepts: List[Dict[str, Any]]
    extensions: Dict[str, Any]
    credits_required: Optional[float] = None
    fee_usd: Optional[float] = None
    usd_per_credit: Optional[float] = None
    usage_mult: Optional[float] = None
    caller_mult: Optional[float] = None
    zero_sdk_claim_hint: Dict[str, Any] = field(default_factory=dict)
    raw_header: Optional[str] = None
    raw_body: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "x402Version": self.x402_version,
            "error": self.error,
            "resource": self.resource,
            "accepts": self.accepts,
            "creditsRequired": self.credits_required,
            "feeUsd": self.fee_usd,
            "usdPerCredit": self.usd_per_credit,
            "usageMult": self.usage_mult,
            "callerMult": self.caller_mult,
            "zeroSdkClaimHint": self.zero_sdk_claim_hint,
        }


@dataclass(frozen=True)
class RpcResponse:
    """Structured response from a Holosol JSON-RPC call."""

    chain: str
    method: str
    endpoint: str
    status_code: int
    result: Any
    raw_json: Any
    headers: Dict[str, str] = field(default_factory=dict)
    auth_mode: str = "free_or_trial"  # "session_url" | "bearer" | "x402_v2" | "free_or_trial"
    payment_response: Optional[Dict[str, Any]] = None
    credits_remaining: Optional[float] = None
    credits_charged: Optional[float] = None
    trial_remaining: Optional[int] = None
    auto_chunks: Optional[int] = None
    session_token_received: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {
            "chain": self.chain,
            "method": self.method,
            "endpoint": self.endpoint,
            "statusCode": self.status_code,
            "authMode": self.auth_mode,
            "result": self.result,
        }
        if self.credits_remaining is not None:
            out["creditsRemaining"] = self.credits_remaining
        if self.credits_charged is not None:
            out["creditsCharged"] = self.credits_charged
        if self.trial_remaining is not None:
            out["trialRemaining"] = self.trial_remaining
        if self.auto_chunks is not None:
            out["autoChunks"] = self.auto_chunks
        if self.payment_response is not None:
            out["paymentResponse"] = self.payment_response
        if self.session_token_received is not None:
            out["sessionTokenReceived"] = self.session_token_received
        return out


class HolosolError(Exception):
    """Base error raised by Holosol A2A client operations."""


class DiscoveryError(HolosolError):
    """Raised when Agent Card or x402 manifest discovery fails."""


class ClaimError(HolosolError):
    """Raised when POST /x402/claim fails or returns an invalid payload."""

    def __init__(self, message: str, status_code: Optional[int] = None, body: Any = None):
        super().__init__(message)
        self.status_code = status_code
        self.body = body


class PaymentRequiredError(HolosolError):
    """Raised on HTTP 402 when no x402 payment_signer is configured or signing declined."""

    def __init__(self, details: PaymentRequiredDetails):
        super().__init__(
            f"HTTP 402 Payment Required ({details.error}). "
            f"Configure a payment_signer for x402 v2 or claim a Zero-SDK session via POST "
            f"{details.zero_sdk_claim_hint.get('claimEndpoint', 'https://holosol.xyz/x402/claim')}."
        )
        self.details = details


class HolosolRpcError(HolosolError):
    """Raised when an upstream JSON-RPC error object or HTTP error is returned."""

    def __init__(
        self,
        message: str,
        code: Optional[int] = None,
        status_code: Optional[int] = None,
        data: Any = None,
    ):
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.data = data
