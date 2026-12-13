"""x402 v2 payment negotiation, rail selection, telemetry, and secret redaction."""

from __future__ import annotations

import base64
import json
import re
from dataclasses import dataclass
from typing import Any, Dict, Mapping, Optional, Union

from .chains import (
    HOLOSOL_BASE_URL,
    HOLOSOL_CLAIM_PATH,
    SOLANA_MAINNET_CAIP2,
    USDC_SOLANA_MINT,
    USDG_SOLANA_MINT,
    USDT_SOLANA_MINT,
    WSOL_MINT,
    resolve_chain,
)

X402_VERSION = 2
HEADER_PAYMENT_REQUIRED = "PAYMENT-REQUIRED"
HEADER_PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE"
HEADER_PAYMENT_RESPONSE = "PAYMENT-RESPONSE"
HEADER_HOLOSOL_SESSION = "X-Holosol-Session"
HOLOSOL_DISCOVERY_MEMO = "holosol.xyz/.well-known/x402.json"

SOLANA_ASSET_MINTS: Dict[str, str] = {
    "usdc": USDC_SOLANA_MINT,
    "usdt": USDT_SOLANA_MINT,
    "usdg": USDG_SOLANA_MINT,
    "sol": WSOL_MINT,
    "wsol": WSOL_MINT,
}

HOLOSOL_FACILITATORS: Dict[str, Dict[str, Any]] = {
    "payai": {
        "id": "payai",
        "url": "https://facilitator.payai.network",
        "feePayer": "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww",
        "supportsMemo": True,
        "minMicroUsdc": 100,
    },
    "kobaru": {
        "id": "kobaru",
        "url": "https://facilitator.kobaru.io",
        "feePayer": "DGPxUsg8CXEAaniz7Qo5jXJpn5oGGBtWKQGcF2Z9XjKi",
        "supportsMemo": False,
        "minMicroUsdc": 100,
    },
    "ultravioleta": {
        "id": "ultravioleta",
        "url": "https://facilitator.ultravioletadao.xyz",
        "feePayer": "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq",
        "supportsMemo": True,
        "minMicroUsdc": 100,
    },
    "dexter": {
        "id": "dexter",
        "url": "https://facilitator.dexter.cash",
        "feePayer": None,
        "supportsMemo": True,
        "minMicroUsdc": 100,
    },
    "mogami": {
        "id": "mogami",
        "url": "https://facilitator.mogami.tech",
        "feePayer": None,
        "supportsMemo": True,
        "minMicroUsdc": 100,
    },
    "holosol-native": {
        "id": "holosol-native",
        "url": "holosol-native",
        "feePayer": None,
        "supportsMemo": False,
        "minMicroUsdc": 0,
    },
}

_SECRET_PATTERNS = (
    (re.compile(r"(/s/)[A-Za-z0-9._-]{6,}"), r"\1[REDACTED]"),
    (re.compile(r"\b(?:hk|wst|hs|holo)_[A-Za-z0-9_-]{8,}\b"), "[REDACTED_SESSION]"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._-]{8,}\b", re.IGNORECASE), "Bearer [REDACTED]"),
    (re.compile(r"(api[-_]?key=)[^&\s\"']+", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"(x-holosol-session:\s*)[^\r\n]+", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"(payment-signature:\s*)[^\r\n]+", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"\b0x[a-fA-F0-9]{64}\b"), "[REDACTED_HEX_64]"),
    (re.compile(r"\b[1-9A-HJ-NP-Za-km-z]{80,96}\b"), "[REDACTED_B58_SECRET]"),
)


def redact_secrets(text: Any) -> str:
    """Scrub session tokens, /s/<token> URLs, bearer headers, and key material."""
    out = str(text or "")
    for pat, repl in _SECRET_PATTERNS:
        out = pat.sub(repl, out)
    return out


def encode_base64_json(obj: Any) -> str:
    raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


def decode_base64_json(b64: str) -> Dict[str, Any]:
    norm = b64.strip().replace("-", "+").replace("_", "/")
    pad = (-len(norm)) % 4
    raw = base64.b64decode(norm + ("=" * pad))
    parsed = json.loads(raw.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("Decoded x402 base64 payload must be a JSON object")
    return parsed


def header_get(headers: Mapping[str, str], name: str) -> Optional[str]:
    target = name.lower()
    for k, v in headers.items():
        if k.lower() == target:
            return v
    return None


@dataclass(frozen=True)
class SelectedRail:
    accepted: Dict[str, Any]
    facilitator_id: str
    network: str
    asset: str
    symbol: str
    fee_payer: Optional[str]
    include_memo: bool
    amount_atomic: int
    decimals: int
    zero_sol_gas: bool


@dataclass(frozen=True)
class HolosolTelemetry:
    credits_remaining: Optional[float] = None
    credits_charged: Optional[float] = None
    credits_required: Optional[float] = None
    trial_remaining: Optional[int] = None
    auto_chunks: Optional[int] = None
    fee_usd: Optional[float] = None
    price_usd_per_credit: Optional[float] = None
    cache: Optional[str] = None
    plane: Optional[str] = None
    payment_response: Optional[Dict[str, Any]] = None

    @classmethod
    def from_headers(cls, headers: Mapping[str, str]) -> "HolosolTelemetry":
        def _as_float(key: str) -> Optional[float]:
            val = header_get(headers, key)
            if val is None or not str(val).strip():
                return None
            try:
                return float(val)
            except ValueError:
                return None

        def _as_int(key: str) -> Optional[int]:
            val = header_get(headers, key)
            if val is None or not str(val).strip():
                return None
            try:
                return int(val)
            except ValueError:
                return None

        pay_resp_dict: Optional[Dict[str, Any]] = None
        pay_resp_hdr = header_get(headers, HEADER_PAYMENT_RESPONSE)
        if pay_resp_hdr:
            try:
                decoded = decode_base64_json(pay_resp_hdr)
                # Strip sessionToken before storing in public telemetry snapshot
                pay_resp_dict = {k: v for k, v in decoded.items() if k != "sessionToken"}
            except Exception:
                pay_resp_dict = None

        return cls(
            credits_remaining=_as_float("X-Holosol-Credits-Remaining"),
            credits_charged=_as_float("X-Holosol-Credits-Charged"),
            credits_required=_as_float("X-Holosol-Credits-Required"),
            trial_remaining=_as_int("X-Holosol-Trial-Remaining"),
            auto_chunks=_as_int("X-Holosol-Auto-Chunks"),
            fee_usd=_as_float("X-Holosol-Fee-Usd"),
            price_usd_per_credit=_as_float("X-Holosol-Price-Usd-Per-Credit"),
            cache=header_get(headers, "X-Holosol-Cache"),
            plane=header_get(headers, "X-Holosol-Plane"),
            payment_response=pay_resp_dict,
        )


class HolosolRpcError(RuntimeError):
    """Raised when a Holosol JSON-RPC endpoint returns an error payload."""

    def __init__(
        self,
        message: str,
        *,
        code: Optional[int] = None,
        data: Any = None,
        status_code: int = 200,
    ) -> None:
        self.code = code
        self.data = data
        self.status_code = status_code
        super().__init__(redact_secrets(message))


class HolosolPaymentRequiredError(HolosolRpcError):
    """Raised on HTTP 402 when no pay_handler is configured or payment cannot proceed."""

    def __init__(
        self,
        required: Mapping[str, Any],
        *,
        selected: Optional[SelectedRail] = None,
        claim_url: str = f"{HOLOSOL_BASE_URL}{HOLOSOL_CLAIM_PATH}",
        message: Optional[str] = None,
    ) -> None:
        self.required = dict(required)
        self.selected = selected
        self.claim_url = claim_url
        default_msg = (
            "HTTP 402 Payment Required from Holosol SuperRPC. "
            f"Configure pay_handler for x402 v2 auto-pay, or claim a Zero-SDK plain URL via POST {claim_url}."
        )
        super().__init__(message or default_msg, code=402, status_code=402)


def parse_payment_required(
    headers: Mapping[str, str],
    body: Optional[Union[bytes, bytearray, str]] = None,
) -> Dict[str, Any]:
    """Decode x402 v2 PAYMENT-REQUIRED header with JSON body fallback."""
    hdr = header_get(headers, HEADER_PAYMENT_REQUIRED)
    if hdr:
        return decode_base64_json(hdr)
    if body:
        text = body.decode("utf-8") if isinstance(body, (bytes, bytearray)) else str(body)
        parsed = json.loads(text)
        if isinstance(parsed, dict) and isinstance(parsed.get("accepts"), list):
            return parsed
    raise ValueError("HTTP 402 response missing PAYMENT-REQUIRED header and accepts[] body")


def detect_facilitator_id(rail: Mapping[str, Any]) -> str:
    extra = rail.get("extra") or {}
    hint = f"{extra.get('facilitator', '')} {extra.get('feePayer', '')}".lower()
    for fac_id, spec in HOLOSOL_FACILITATORS.items():
        fp = (spec.get("feePayer") or "").lower()
        if fac_id in hint or (fp and fp in hint):
            return fac_id
    return "custom"


def select_payment_rail(
    required: Mapping[str, Any],
    *,
    network: Union[str, int, None] = "solana",
    asset: str = "usdc",
    facilitator: str = "auto",
) -> SelectedRail:
    """Select an x402 v2 payment rail from accepts[] for Solana or any EVM chain."""
    accepts = required.get("accepts") or []
    if not accepts:
        raise ValueError("x402 PaymentRequired payload has no accepts[] rails")

    target_caip2: Optional[str] = None
    if network is not None:
        raw_net = str(network).strip()
        if ":" in raw_net:
            target_caip2 = raw_net
        else:
            target_caip2 = resolve_chain(raw_net).caip2

    asset_norm = (asset or "usdc").strip().lower()
    fac_norm = (facilitator or "auto").strip().lower()
    if fac_norm != "auto" and fac_norm not in HOLOSOL_FACILITATORS:
        raise ValueError(f"Unsupported facilitator '{facilitator}'")

    def _matches(rail: Mapping[str, Any]) -> bool:
        if rail.get("scheme") != "exact":
            return False
        if target_caip2 and rail.get("network") != target_caip2:
            return False
        extra = rail.get("extra") or {}
        symbol = str(extra.get("symbol", "")).strip().lower()
        rail_asset = str(rail.get("asset", "")).strip()
        if target_caip2 == SOLANA_MAINNET_CAIP2 and asset_norm in SOLANA_ASSET_MINTS:
            if rail_asset == SOLANA_ASSET_MINTS[asset_norm]:
                return True
        if symbol and symbol == asset_norm:
            return True
        if rail_asset.lower() == asset_norm:
            return True
        return False

    candidates = [a for a in accepts if isinstance(a, Mapping) and _matches(a)]
    if not candidates and target_caip2 is None:
        candidates = [a for a in accepts if isinstance(a, Mapping) and a.get("scheme") == "exact"]
    if not candidates:
        raise ValueError(
            f"No exact x402 rail matching network='{target_caip2 or 'any'}' asset='{asset}' in accepts[]"
        )

    base_rail = candidates[0]
    if fac_norm != "auto":
        for cand in candidates:
            if detect_facilitator_id(cand) == fac_norm:
                base_rail = cand
                break

    base_extra = dict(base_rail.get("extra") or {})
    rail_network = str(base_rail.get("network", target_caip2 or SOLANA_MAINNET_CAIP2))
    is_sol_native = rail_network == SOLANA_MAINNET_CAIP2 and asset_norm in ("sol", "wsol")

    if is_sol_native:
        return SelectedRail(
            accepted=dict(base_rail),
            facilitator_id="holosol-native",
            network=rail_network,
            asset=str(base_rail.get("asset", WSOL_MINT)),
            symbol=str(base_extra.get("symbol", "SOL")),
            fee_payer=base_extra.get("feePayer"),
            include_memo=False,
            amount_atomic=int(base_rail["amount"]),
            decimals=int(base_extra.get("decimals", 9)),
            zero_sol_gas=bool(base_extra.get("feePayer")),
        )

    pinned = HOLOSOL_FACILITATORS.get(fac_norm) if fac_norm != "auto" else None
    detected_id = pinned["id"] if pinned else detect_facilitator_id(base_rail)
    fac_spec = pinned or HOLOSOL_FACILITATORS.get(detected_id)

    fee_payer = (
        (pinned["feePayer"] if pinned else None)
        or base_extra.get("feePayer")
        or (fac_spec["feePayer"] if fac_spec else None)
    )
    fac_url = (
        (pinned["url"] if pinned else None)
        or base_extra.get("facilitator")
        or (fac_spec["url"] if fac_spec else None)
    )

    is_solana_usdc = rail_network == SOLANA_MAINNET_CAIP2 and str(base_rail.get("asset")) == USDC_SOLANA_MINT
    min_atomic = int(fac_spec["minMicroUsdc"]) if (fac_spec and is_solana_usdc) else 0
    amount_atomic = max(int(base_rail["amount"]), min_atomic)
    include_memo = bool(fac_spec["supportsMemo"]) if (fac_spec and rail_network == SOLANA_MAINNET_CAIP2) else False
    decimals = int(base_extra.get("decimals", 6))
    symbol = str(base_extra.get("symbol", asset.upper()))

    merged_extra = dict(base_extra)
    merged_extra.setdefault("symbol", symbol)
    merged_extra.setdefault("decimals", decimals)
    if fee_payer:
        merged_extra["feePayer"] = fee_payer
    if fac_url:
        merged_extra["facilitator"] = fac_url

    accepted = {**base_rail, "amount": str(amount_atomic), "extra": merged_extra}
    return SelectedRail(
        accepted=accepted,
        facilitator_id=detected_id,
        network=rail_network,
        asset=str(base_rail.get("asset", "")),
        symbol=symbol,
        fee_payer=fee_payer,
        include_memo=include_memo,
        amount_atomic=amount_atomic,
        decimals=decimals,
        zero_sol_gas=bool(fee_payer) if rail_network == SOLANA_MAINNET_CAIP2 else False,
    )


def build_payment_payload(
    required: Mapping[str, Any],
    accepted: Union[SelectedRail, Mapping[str, Any]],
    payload: Union[str, Mapping[str, Any]],
) -> Dict[str, Any]:
    """Build an x402 v2 PaymentPayload envelope preserving resource and Bazaar echo."""
    accepted_dict = dict(accepted.accepted) if isinstance(accepted, SelectedRail) else dict(accepted)
    payload_dict = {"transaction": payload} if isinstance(payload, str) else dict(payload)
    envelope: Dict[str, Any] = {
        "x402Version": X402_VERSION,
        "accepted": accepted_dict,
        "payload": payload_dict,
    }
    if required.get("resource"):
        envelope["resource"] = required["resource"]
    bazaar = (required.get("extensions") or {}).get("bazaar")
    if bazaar:
        envelope["extensions"] = {"bazaar": bazaar}
    return envelope


def extract_session_token(headers: Mapping[str, str]) -> Optional[str]:
    """Extract a reusable Holosol session token from response headers."""
    direct = header_get(headers, HEADER_HOLOSOL_SESSION)
    if direct and direct.strip():
        return direct.strip()
    pay_resp = header_get(headers, HEADER_PAYMENT_RESPONSE)
    if pay_resp:
        try:
            decoded = decode_base64_json(pay_resp)
            tok = decoded.get("sessionToken") or decoded.get("token")
            if isinstance(tok, str) and tok.strip():
                return tok.strip()
        except Exception:
            pass
    return None
