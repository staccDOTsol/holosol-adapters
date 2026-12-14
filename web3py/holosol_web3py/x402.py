"""x402 v2 protocol helpers and Zero-SDK /x402/claim client for Holosol SuperRPC."""

from __future__ import annotations

import base64
import json
import re
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Mapping, Optional, Tuple, Union

from .chains import (
    HOLOSOL_BASE_URL,
    HOLOSOL_EVM_CHAINS,
    SOLANA_MAINNET_CAIP2,
    get_holosol_evm_url,
    get_holosol_rpc_url,
    resolve_chain,
)

X402_VERSION = 2

HEADER_PAYMENT_REQUIRED = "PAYMENT-REQUIRED"
HEADER_PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE"
HEADER_PAYMENT_RESPONSE = "PAYMENT-RESPONSE"
HEADER_HOLOSOL_SESSION = "X-Holosol-Session"
HEADER_CREDITS_REMAINING = "X-Holosol-Credits-Remaining"
HEADER_TRIAL_REMAINING = "X-Holosol-Trial-Remaining"

USDC_SOLANA_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
USDT_SOLANA_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
USDG_SOLANA_MINT = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"
WSOL_MINT = "So11111111111111111111111111111111111111112"

SOLANA_TREASURY = "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv"
SOLANA_USDC_ATA = "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK"
SOLANA_USDT_ATA = "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn"
SOLANA_USDG_ATA = "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC"
EVM_TREASURY = "0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1"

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
        "url": "https://x402.dexter.cash",
        "feePayer": "",
        "supportsMemo": False,
        "minMicroUsdc": 100,
    },
    "mogami": {
        "id": "mogami",
        "url": "https://facilitator.mogami.tech",
        "feePayer": "",
        "supportsMemo": False,
        "minMicroUsdc": 100,
    },
}

_SECRET_PATTERNS = (
    (re.compile(r"(/s/)[^/?#\s\"']+"), r"\1[REDACTED_SESSION]"),
    (re.compile(r"\b(?:hk|wst|hs)_[A-Za-z0-9_-]{6,}\b"), "[REDACTED_SESSION]"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._-]{6,}\b", re.IGNORECASE), "Bearer [REDACTED]"),
    (re.compile(r"(api[-_]?key=)[^&\s\"']+", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"(x-holosol-session:\s*)[^\r\n]+", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"\b0x[a-fA-F0-9]{64}\b"), "[REDACTED_HEX64]"),
    (re.compile(r"([1-9A-HJ-NP-Za-km-z]{80,96})"), "[REDACTED_KEY_OR_SIG]"),
)


class HolosolError(RuntimeError):
    """Base error for Holosol transport, x402, or claim failures."""


class PaymentRequiredError(HolosolError):
    """Raised on HTTP 402 when no pay_handler is configured or payment failed."""

    def __init__(
        self,
        message: str,
        *,
        required: Optional[Dict[str, Any]] = None,
        selected: Optional["SelectedRail"] = None,
        status_code: int = 402,
    ) -> None:
        super().__init__(redact_secrets(message))
        self.required = required
        self.selected = selected
        self.status_code = status_code


class PaymentBudgetError(PaymentRequiredError):
    """Raised when an x402 quote exceeds max_payment_amount."""


class ClaimError(HolosolError):
    """Raised when POST /x402/claim fails (invalid tx, wrong recipient, or 409 replay)."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        body: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(redact_secrets(message))
        self.status_code = status_code
        self.body = body


@dataclass(frozen=True)
class HTTPResponse:
    """Minimal dependency-free HTTP response representation."""

    status_code: int
    headers: Dict[str, str]
    body: bytes


HTTPTransportFn = Callable[[str, str, Mapping[str, str], bytes, float], HTTPResponse]


@dataclass(frozen=True)
class SelectedRail:
    accepted: Dict[str, Any]
    network: str
    asset: str
    facilitator_id: str
    fee_payer: Optional[str]
    include_memo: bool
    amount_atomic: int
    decimals: int
    zero_sol_gas: bool


@dataclass(frozen=True)
class HolosolResponseMeta:
    session_token: Optional[str] = None
    credits_remaining: Optional[float] = None
    trial_remaining: Optional[int] = None
    payment_response: Optional[Dict[str, Any]] = None


@dataclass(frozen=True)
class ClaimResult:
    session_token: str
    solana_url: str
    base_url: str
    claim_chain: str
    credits: Optional[float] = None
    usd_value: Optional[float] = None
    asset: Optional[str] = None
    raw: Dict[str, Any] = field(default_factory=dict)

    def evm_url(self, chain: Union[str, int]) -> str:
        return get_holosol_evm_url(chain, base_url=self.base_url, session_token=self.session_token)

    def rpc_url(self, chain: Union[str, int]) -> str:
        return get_holosol_rpc_url(chain, base_url=self.base_url, session_token=self.session_token)

    def all_evm_urls(self) -> Dict[str, str]:
        return {slug: self.evm_url(slug) for slug in HOLOSOL_EVM_CHAINS}

    def __repr__(self) -> str:
        return (
            f"ClaimResult(claim_chain={self.claim_chain!r}, credits={self.credits!r}, "
            f"usd_value={self.usd_value!r}, asset={self.asset!r}, session_token='[REDACTED]')"
        )


def redact_secrets(text: str) -> str:
    """Scrub session tokens, /s/<token> paths, Bearer tokens, and keys from text."""
    out = str(text or "")
    for pattern, repl in _SECRET_PATTERNS:
        out = pattern.sub(repl, out)
    return out


def header_get(headers: Mapping[str, str], name: str) -> Optional[str]:
    target = name.lower()
    for k, v in headers.items():
        if k.lower() == target:
            return v
    return None


def encode_base64_json(obj: Any) -> str:
    raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


def decode_base64_json(b64: str) -> Dict[str, Any]:
    norm = b64.strip().replace("-", "+").replace("_", "/")
    pad = (-len(norm)) % 4
    raw = base64.b64decode(norm + ("=" * pad))
    parsed = json.loads(raw.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("Decoded base64 x402 payload is not a JSON object")
    return parsed


def default_urllib_transport(
    method: str,
    url: str,
    headers: Mapping[str, str],
    body: bytes,
    timeout: float,
) -> HTTPResponse:
    """Zero-dependency HTTP transport using Python stdlib urllib.request."""
    req = urllib.request.Request(
        url=url,
        data=body if body else None,
        headers=dict(headers),
        method=method.upper(),
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return HTTPResponse(
                status_code=int(getattr(resp, "status", resp.getcode())),
                headers={k: v for k, v in resp.headers.items()},
                body=resp.read(),
            )
    except urllib.error.HTTPError as exc:
        try:
            resp_body = exc.read() if exc.fp is not None else b""
            resp_headers = {k: v for k, v in exc.headers.items()} if exc.headers else {}
            return HTTPResponse(
                status_code=int(exc.code),
                headers=resp_headers,
                body=resp_body,
            )
        finally:
            exc.close()


def parse_payment_required(
    headers: Mapping[str, str],
    body: Optional[Union[bytes, str]] = None,
) -> Dict[str, Any]:
    """Decode x402 v2 PaymentRequired from PAYMENT-REQUIRED header or JSON body fallback."""
    hdr = header_get(headers, HEADER_PAYMENT_REQUIRED)
    if hdr:
        return decode_base64_json(hdr)
    if body:
        text = body.decode("utf-8", errors="replace") if isinstance(body, (bytes, bytearray)) else str(body)
        parsed = json.loads(text)
        if isinstance(parsed, dict) and isinstance(parsed.get("accepts"), list):
            return parsed
    raise PaymentRequiredError("HTTP 402 response missing PAYMENT-REQUIRED header and accepts[] body")


def detect_facilitator_id(rail: Mapping[str, Any]) -> str:
    extra = rail.get("extra") or {}
    hint = f"{extra.get('facilitator', '')} {extra.get('feePayer', '')}".lower()
    for fac_id, spec in HOLOSOL_FACILITATORS.items():
        fp = (spec.get("feePayer") or "").lower()
        if fac_id in hint or (fp and fp in hint):
            return fac_id
    return "custom"


def _parse_atomic_amount(rail: Mapping[str, Any]) -> int:
    raw = rail.get("amount", rail.get("maxAmountRequired"))
    if raw is None:
        raise PaymentRequiredError("x402 rail missing amount / maxAmountRequired")
    return int(str(raw))


def select_payment_rail(
    required: Mapping[str, Any],
    *,
    network: Optional[str] = None,
    asset: str = "usdc",
    facilitator: str = "auto",
    max_amount: Optional[int] = None,
) -> SelectedRail:
    """Select an x402 v2 payment rail (Solana USDC/SOL or EVM exact) with optional budget cap."""
    accepts = required.get("accepts") or []
    if not isinstance(accepts, list) or not accepts:
        raise PaymentRequiredError("x402 PaymentRequired payload has no accepts[] rails", required=dict(required))

    target_net = (network or SOLANA_MAINNET_CAIP2).strip()
    asset_norm = (asset or "usdc").strip().lower()

    if target_net.startswith("eip155:"):
        evm_matches = [
            a
            for a in accepts
            if a.get("scheme") == "exact" and str(a.get("network", "")).lower() == target_net.lower()
        ]
        if not evm_matches:
            raise PaymentRequiredError(
                f"No exact EVM payment rail advertised for {target_net}",
                required=dict(required),
            )
        chosen = evm_matches[0]
        if asset_norm not in ("auto", "any"):
            for candidate in evm_matches:
                extra = candidate.get("extra") or {}
                sym = str(extra.get("symbol") or extra.get("name") or "").lower()
                if asset_norm == sym or asset_norm == str(candidate.get("asset", "")).lower():
                    chosen = candidate
                    break
        amount_atomic = _parse_atomic_amount(chosen)
        if max_amount is not None and amount_atomic > max_amount:
            raise PaymentBudgetError(
                f"Quoted x402 amount {amount_atomic} exceeds max_payment_amount {max_amount}",
                required=dict(required),
            )
        extra = dict(chosen.get("extra") or {})
        return SelectedRail(
            accepted=dict(chosen),
            network=str(chosen.get("network")),
            asset=str(chosen.get("asset", "")),
            facilitator_id=detect_facilitator_id(chosen),
            fee_payer=extra.get("feePayer"),
            include_memo=False,
            amount_atomic=amount_atomic,
            decimals=int(extra.get("decimals", 6)),
            zero_sol_gas=bool(extra.get("feePayer")),
        )

    # Solana rail selection (default: USDC with 0 SOL gas facilitator)
    want_sol = asset_norm == "sol"
    want_mint = WSOL_MINT if want_sol else USDC_SOLANA_MINT
    if asset_norm == "usdt":
        want_mint = USDT_SOLANA_MINT
    elif asset_norm == "usdg":
        want_mint = USDG_SOLANA_MINT

    solana_matches = [
        a
        for a in accepts
        if a.get("scheme") == "exact"
        and a.get("network") == SOLANA_MAINNET_CAIP2
        and a.get("asset") == want_mint
    ]
    if not solana_matches:
        raise PaymentRequiredError(
            f"No Solana exact {asset_norm.upper()} rail advertised in 402 accepts[]",
            required=dict(required),
        )

    # Prefer a rail with a 0-SOL-gas feePayer if multiple are offered.
    base_rail = next(
        (a for a in solana_matches if (a.get("extra") or {}).get("feePayer")),
        solana_matches[0],
    )

    if want_sol:
        extra = dict(base_rail.get("extra") or {})
        amount_atomic = _parse_atomic_amount(base_rail)
        if max_amount is not None and amount_atomic > max_amount:
            raise PaymentBudgetError(
                f"Quoted x402 amount {amount_atomic} exceeds max_payment_amount {max_amount}",
                required=dict(required),
            )
        return SelectedRail(
            accepted=dict(base_rail),
            network=SOLANA_MAINNET_CAIP2,
            asset=want_mint,
            facilitator_id="holosol-native",
            fee_payer=extra.get("feePayer"),
            include_memo=False,
            amount_atomic=amount_atomic,
            decimals=int(extra.get("decimals", 9)),
            zero_sol_gas=bool(extra.get("feePayer")),
        )

    fac_norm = (facilitator or "auto").strip().lower()
    pinned = None
    if fac_norm != "auto":
        if fac_norm not in HOLOSOL_FACILITATORS:
            raise ValueError(
                f"Unsupported facilitator '{facilitator}'. Supported: auto, {', '.join(HOLOSOL_FACILITATORS)}"
            )
        pinned = HOLOSOL_FACILITATORS[fac_norm]
        # Prefer a matching advertised rail if present.
        for candidate in solana_matches:
            if detect_facilitator_id(candidate) == fac_norm:
                base_rail = candidate
                break

    detected_id = pinned["id"] if pinned else detect_facilitator_id(base_rail)
    fac_spec = pinned or HOLOSOL_FACILITATORS.get(detected_id)
    base_extra = dict(base_rail.get("extra") or {})
    fee_payer = (
        (pinned["feePayer"] if pinned and pinned.get("feePayer") else None)
        or base_extra.get("feePayer")
        or (fac_spec["feePayer"] if fac_spec and fac_spec.get("feePayer") else None)
    )
    fac_url = (
        (pinned["url"] if pinned else None)
        or base_extra.get("facilitator")
        or (fac_spec["url"] if fac_spec else None)
    )
    min_micro = int(fac_spec["minMicroUsdc"]) if fac_spec else 100
    amount_atomic = max(_parse_atomic_amount(base_rail), min_micro)
    if max_amount is not None and amount_atomic > max_amount:
        raise PaymentBudgetError(
            f"Quoted x402 amount {amount_atomic} exceeds max_payment_amount {max_amount}",
            required=dict(required),
        )
    include_memo = bool(fac_spec["supportsMemo"]) if fac_spec else False

    merged_extra = {**base_extra, "symbol": asset_norm.upper(), "decimals": 6}
    if fee_payer:
        merged_extra["feePayer"] = fee_payer
    if fac_url:
        merged_extra["facilitator"] = fac_url

    accepted = {**base_rail, "amount": str(amount_atomic), "extra": merged_extra}
    return SelectedRail(
        accepted=accepted,
        network=SOLANA_MAINNET_CAIP2,
        asset=want_mint,
        facilitator_id=detected_id,
        fee_payer=fee_payer,
        include_memo=include_memo,
        amount_atomic=amount_atomic,
        decimals=6,
        zero_sol_gas=bool(fee_payer),
    )


def build_payment_payload(
    required: Mapping[str, Any],
    accepted: Mapping[str, Any],
    payload: Mapping[str, Any],
) -> Dict[str, Any]:
    """Build an x402 v2 PaymentPayload envelope preserving resource and Bazaar extension echo."""
    envelope: Dict[str, Any] = {
        "x402Version": X402_VERSION,
        "accepted": dict(accepted),
        "payload": dict(payload),
    }
    if required.get("resource"):
        envelope["resource"] = required["resource"]
    bazaar = (required.get("extensions") or {}).get("bazaar")
    if bazaar:
        envelope["extensions"] = {"bazaar": bazaar}
    return envelope


def build_solana_payment_payload(
    required: Mapping[str, Any],
    accepted: Mapping[str, Any],
    tx_base64: str,
) -> Dict[str, Any]:
    """Wrap a base64-encoded Solana v0 transaction into an x402 v2 PaymentPayload."""
    return build_payment_payload(required, accepted, {"transaction": tx_base64})


def extract_session_token(headers: Mapping[str, str]) -> Optional[str]:
    direct = header_get(headers, HEADER_HOLOSOL_SESSION)
    if direct and direct.strip():
        return direct.strip()
    pay_resp = header_get(headers, HEADER_PAYMENT_RESPONSE)
    if pay_resp:
        try:
            decoded = decode_base64_json(pay_resp)
            tok = decoded.get("sessionToken") or decoded.get("session_token")
            if isinstance(tok, str) and tok.strip():
                return tok.strip()
        except Exception:
            pass
    return None


def parse_holosol_response_meta(headers: Mapping[str, str]) -> HolosolResponseMeta:
    """Extract Holosol session, remaining credits, trial counter, and decoded PAYMENT-RESPONSE."""
    pay_resp_decoded: Optional[Dict[str, Any]] = None
    pay_resp_hdr = header_get(headers, HEADER_PAYMENT_RESPONSE)
    if pay_resp_hdr:
        try:
            pay_resp_decoded = decode_base64_json(pay_resp_hdr)
        except Exception:
            pay_resp_decoded = None

    token = header_get(headers, HEADER_HOLOSOL_SESSION)
    if token:
        token = token.strip() or None
    if not token and pay_resp_decoded:
        raw_tok = pay_resp_decoded.get("sessionToken") or pay_resp_decoded.get("session_token")
        if isinstance(raw_tok, str) and raw_tok.strip():
            token = raw_tok.strip()

    credits_remaining: Optional[float] = None
    credits_hdr = header_get(headers, HEADER_CREDITS_REMAINING)
    if credits_hdr is not None:
        try:
            credits_remaining = float(credits_hdr.strip())
        except ValueError:
            pass

    trial_remaining: Optional[int] = None
    trial_hdr = header_get(headers, HEADER_TRIAL_REMAINING)
    if trial_hdr is not None:
        try:
            trial_remaining = int(trial_hdr.strip())
        except ValueError:
            pass

    return HolosolResponseMeta(
        session_token=token,
        credits_remaining=credits_remaining,
        trial_remaining=trial_remaining,
        payment_response=pay_resp_decoded,
    )


def _extract_token_from_url(url: str) -> Optional[str]:
    m = re.search(r"/s/([^/?#]+)", url)
    return m.group(1) if m else None


def claim_zero_sdk_session(
    chain: Union[str, int],
    tx_hash_or_sig: str,
    *,
    base_url: str = HOLOSOL_BASE_URL,
    timeout: float = 30.0,
    http_transport: Optional[HTTPTransportFn] = None,
) -> ClaimResult:
    """
    Claim a Zero-SDK Plain-URL session via POST /x402/claim across any of the 14 Holosol chains.

    Supports:
      - Solana (`chain="solana"`): native SOL, USDC, USDT, or USDG transfer txSig
      - All 13 EVM chains (`ethereum`, `base`, `arbitrum`, `optimism`, `polygon`, `avalanche`,
        `bnb`, `monad`, `sei`, `xlayer`, `hyperevm`, `elysium`, `robinhood`): native gas or
        ERC-20 USDC/USDT/USDG/NOFLOWERS transfer txHash
    """
    spec = resolve_chain(chain)
    tx_id = str(tx_hash_or_sig or "").strip()
    if not tx_id:
        raise ValueError("tx_hash_or_sig must be a non-empty transaction hash or signature")

    if spec.family == "solana":
        req_payload: Dict[str, Any] = {"chain": "solana", "txSig": tx_id}
    else:
        req_payload = {"chain": spec.slug, "txHash": tx_id}

    url = f"{base_url.rstrip('/')}/x402/claim"
    body_bytes = json.dumps(req_payload, separators=(",", ":")).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "holosol-web3py/0.1.1",
    }
    transport = http_transport or default_urllib_transport
    resp = transport("POST", url, headers, body_bytes, timeout)

    parsed: Dict[str, Any] = {}
    if resp.body:
        try:
            obj = json.loads(resp.body.decode("utf-8", errors="replace"))
            if isinstance(obj, dict):
                parsed = obj
        except json.JSONDecodeError:
            parsed = {}

    if resp.status_code < 200 or resp.status_code >= 300:
        err_msg = parsed.get("error") or parsed.get("message") or f"HTTP {resp.status_code}"
        raise ClaimError(
            f"Holosol /x402/claim failed ({resp.status_code}): {err_msg}",
            status_code=resp.status_code,
            body=parsed or None,
        )

    token = (
        parsed.get("sessionToken")
        or parsed.get("token")
        or parsed.get("session_token")
        or header_get(resp.headers, HEADER_HOLOSOL_SESSION)
    )
    if not token:
        for url_key in ("solanaUrl", "rpcUrl", "url", "sessionUrl", "evmUrl"):
            candidate_url = parsed.get(url_key)
            if isinstance(candidate_url, str):
                token = _extract_token_from_url(candidate_url)
                if token:
                    break
    if not isinstance(token, str) or not token.strip():
        raise ClaimError(
            "Holosol /x402/claim returned 200 but omitted sessionToken / session URL",
            status_code=resp.status_code,
            body=parsed,
        )
    token = token.strip()

    credits_val = parsed.get("credits") or parsed.get("creditsAdded") or parsed.get("creditsRemaining")
    usd_val = parsed.get("usdValue") or parsed.get("usd") or parsed.get("amountUsd")
    asset_val = parsed.get("asset") or parsed.get("symbol")

    return ClaimResult(
        session_token=token,
        solana_url=get_holosol_rpc_url("solana", base_url=base_url, session_token=token),
        base_url=base_url.rstrip("/"),
        claim_chain=spec.slug,
        credits=float(credits_val) if credits_val is not None else None,
        usd_value=float(usd_val) if usd_val is not None else None,
        asset=str(asset_val) if asset_val is not None else None,
        raw=parsed,
    )


def claim_trial_key(
    *,
    trial_url: str = "https://holosol.xyz/api/trial-key",
    base_url: str = HOLOSOL_BASE_URL,
    timeout: float = 8.0,
    http_transport: Optional[HTTPTransportFn] = None,
) -> Optional[Dict[str, Any]]:
    """Lazily claim a 1-call free Holosol starter trial key via POST /api/trial-key (never called on import)."""
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "holosol-web3py/0.1.1",
    }
    transport = http_transport or default_urllib_transport
    try:
        resp = transport("POST", trial_url, headers, b"{}", timeout)
    except Exception:
        return None
    if resp.status_code != 200 or not resp.body:
        return None
    try:
        parsed = json.loads(resp.body.decode("utf-8", errors="replace"))
    except Exception:
        return None
    if not isinstance(parsed, dict):
        return None
    trial_key = str(parsed.get("trialKey") or parsed.get("sessionToken") or "").strip()
    session_url = str(parsed.get("sessionUrl") or "").strip()
    if not session_url and trial_key:
        session_url = get_holosol_rpc_url("solana", base_url=base_url, session_token=trial_key)
    if not trial_key and session_url:
        trial_key = _extract_token_from_url(session_url) or ""
    if not session_url:
        return None
    out = dict(parsed)
    out["sessionUrl"] = session_url
    if trial_key:
        out["trialKey"] = trial_key
    return out
