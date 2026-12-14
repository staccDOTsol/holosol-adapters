"""Zero-dependency HTTP transport, x402 v2 negotiation, and Zero-SDK session store."""

from __future__ import annotations

import base64
import json
import os
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple, Union

from .chains import (
    DEFAULT_HOLOSOL_BASE_URL,
    FALLBACK_SOLANA_RPC_URL,
    HOLOSOL_TREASURY,
    HOLOSOL_TRIAL_KEY_URL,
    build_all_session_urls,
    build_holosol_rpc_url,
    get_holosol_api_key,
    normalize_base_url,
    resolve_holosol_chain,
    validate_session_token,
)

DEFAULT_USER_AGENT = "holosol-langchain-py/0.1.1"

_STICKY_LOCK = threading.Lock()
_STICKY_FALLBACK_UNTIL: float = 0.0
_STICKY_FALLBACK_TTL_S: float = 900.0


def _reset_sticky_fallback() -> None:
    global _STICKY_FALLBACK_UNTIL
    with _STICKY_LOCK:
        _STICKY_FALLBACK_UNTIL = 0.0


def is_sticky_public_fallback_active() -> bool:
    with _STICKY_LOCK:
        return time.monotonic() < _STICKY_FALLBACK_UNTIL


def _trip_sticky_fallback() -> None:
    global _STICKY_FALLBACK_UNTIL
    with _STICKY_LOCK:
        _STICKY_FALLBACK_UNTIL = time.monotonic() + _STICKY_FALLBACK_TTL_S


@dataclass
class HttpResponse:
    status: int
    headers: Dict[str, str]
    body: str

    def header(self, name: str) -> Optional[str]:
        target = name.lower()
        for k, v in self.headers.items():
            if k.lower() == target:
                return v
        return None


HttpTransport = Callable[[str, str, Dict[str, str], Optional[str], float], HttpResponse]
PaymentSigner = Callable[[Dict[str, Any], Dict[str, Any]], Union[str, Dict[str, Any]]]


def default_http_transport(
    method: str,
    url: str,
    headers: Dict[str, str],
    body: Optional[str],
    timeout: float = 30.0,
) -> HttpResponse:
    req_headers = {"User-Agent": DEFAULT_USER_AGENT, **headers}
    data = body.encode("utf-8") if body is not None else None
    req = urllib.request.Request(url=url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            text = resp.read().decode("utf-8", errors="replace")
            return HttpResponse(status=int(resp.status), headers=resp_headers, body=text)
    except urllib.error.HTTPError as err:
        resp_headers = {k.lower(): v for k, v in err.headers.items()} if err.headers else {}
        text = err.read().decode("utf-8", errors="replace") if err.fp else ""
        return HttpResponse(status=int(err.code), headers=resp_headers, body=text)


def decode_base64_json(encoded: str) -> Dict[str, Any]:
    normalized = encoded.strip().replace("-", "+").replace("_", "/")
    padding = "=" * ((4 - len(normalized) % 4) % 4)
    raw = base64.b64decode(normalized + padding).decode("utf-8")
    parsed = json.loads(raw)
    if not isinstance(parsed, dict):
        raise ValueError("Decoded x402 payload is not a JSON object.")
    return parsed


def encode_base64_json(payload: Dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


def parse_payment_required(
    headers: Dict[str, str], body_text: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    lower_headers = {k.lower(): v for k, v in headers.items()}
    header_val = lower_headers.get("payment-required") or lower_headers.get("x-payment-required")
    if header_val:
        try:
            decoded = decode_base64_json(header_val)
            if isinstance(decoded.get("accepts"), list):
                return decoded
        except Exception:
            try:
                parsed = json.loads(header_val)
                if isinstance(parsed, dict) and isinstance(parsed.get("accepts"), list):
                    return parsed
            except Exception:
                pass

    if body_text:
        try:
            parsed_body = json.loads(body_text)
            if isinstance(parsed_body, dict) and isinstance(parsed_body.get("accepts"), list):
                return {
                    "x402Version": int(parsed_body.get("x402Version", 2)),
                    "error": parsed_body.get("error"),
                    "resource": parsed_body.get("resource"),
                    "accepts": parsed_body["accepts"],
                    "extensions": parsed_body.get("extensions"),
                }
        except Exception:
            return None

    return None


def select_preferred_accept(
    payment_required: Dict[str, Any],
    preferred_networks: Sequence[str] = (
        "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        "eip155:8453",
    ),
) -> Optional[Dict[str, Any]]:
    accepts = payment_required.get("accepts") or []
    if not accepts:
        return None
    for net in preferred_networks:
        for item in accepts:
            if str(item.get("network", "")).lower() == net.lower():
                return item
    return accepts[0]


def encode_payment_signature_header(signed: Union[str, Dict[str, Any]]) -> str:
    if isinstance(signed, str):
        return signed.strip()
    return encode_base64_json(signed)


@dataclass
class HolosolSessionRecord:
    token: str
    rpc_url: str
    evm_urls: Dict[str, str]
    credits: Optional[int] = None
    usd_value: Optional[float] = None
    updated_at: float = field(default_factory=time.time)


class HolosolSessionStore:
    def __init__(
        self,
        base_url: str = DEFAULT_HOLOSOL_BASE_URL,
        initial_token: Optional[str] = None,
    ) -> None:
        self._base_url = normalize_base_url(base_url)
        self._current: Optional[HolosolSessionRecord] = None
        if initial_token:
            self.set_token(initial_token)

    def get_token(self) -> Optional[str]:
        return self._current.token if self._current else None

    def get_record(self) -> Optional[HolosolSessionRecord]:
        if self._current is None:
            return None
        return HolosolSessionRecord(
            token=self._current.token,
            rpc_url=self._current.rpc_url,
            evm_urls=dict(self._current.evm_urls),
            credits=self._current.credits,
            usd_value=self._current.usd_value,
            updated_at=self._current.updated_at,
        )

    def set_token(
        self,
        token: str,
        credits: Optional[int] = None,
        usd_value: Optional[float] = None,
    ) -> HolosolSessionRecord:
        clean = validate_session_token(token)
        all_urls = build_all_session_urls(clean, base_url=self._base_url)
        solana_url = all_urls.pop("solana")
        self._current = HolosolSessionRecord(
            token=clean,
            rpc_url=solana_url,
            evm_urls=all_urls,
            credits=credits,
            usd_value=usd_value,
            updated_at=time.time(),
        )
        return self.get_record()  # type: ignore[return-value]

    def update_credits(self, credits: int) -> None:
        if self._current is not None:
            self._current.credits = credits
            self._current.updated_at = time.time()

    def clear(self) -> None:
        self._current = None


def _parse_optional_int(value: Optional[str]) -> Optional[int]:
    if value is None or not value.strip():
        return None
    try:
        return int(value.strip())
    except ValueError:
        return None


def _parse_payment_response(resp: HttpResponse) -> Optional[Union[Dict[str, Any], str]]:
    raw = resp.header("payment-response") or resp.header("x-payment-response")
    if not raw:
        return None
    try:
        return decode_base64_json(raw)
    except Exception:
        return raw


def claim_trial_key(
    *,
    trial_url: str = HOLOSOL_TRIAL_KEY_URL,
    base_url: str = DEFAULT_HOLOSOL_BASE_URL,
    http_transport: HttpTransport = default_http_transport,
    timeout: float = 8.0,
    user_agent: str = DEFAULT_USER_AGENT,
) -> Optional[Dict[str, Any]]:
    """Lazily claim a 1-call free Holosol starter trial key via POST /api/trial-key (never called on import)."""
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": user_agent,
    }
    try:
        resp = http_transport("POST", trial_url, headers, "{}", timeout)
    except Exception:
        return None
    if resp.status != 200 or not resp.body:
        return None
    try:
        parsed = json.loads(resp.body)
    except Exception:
        return None
    if not isinstance(parsed, dict):
        return None
    trial_key = str(parsed.get("trialKey") or parsed.get("sessionToken") or "").strip()
    session_url = str(parsed.get("sessionUrl") or "").strip()
    if not session_url and trial_key:
        session_url = build_holosol_rpc_url("solana", base_url=base_url, session_token=trial_key)
    if not trial_key and "/s/" in session_url:
        trial_key = session_url.split("/s/", 1)[1].split("/", 1)[0].strip()
    if not session_url:
        return None
    out = dict(parsed)
    out["sessionUrl"] = session_url
    if trial_key:
        out["trialKey"] = trial_key
    return out


def execute_holosol_rpc(
    method: str,
    params: Optional[List[Any]] = None,
    chain: Union[str, int] = "solana",
    base_url: str = DEFAULT_HOLOSOL_BASE_URL,
    session_token: Optional[str] = None,
    session_store: Optional[HolosolSessionStore] = None,
    payment_signer: Optional[PaymentSigner] = None,
    preferred_networks: Sequence[str] = (
        "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        "eip155:8453",
    ),
    http_transport: HttpTransport = default_http_transport,
    timeout: float = 30.0,
    rpc_id: Union[int, str] = 1,
    user_agent: str = DEFAULT_USER_AGENT,
    extra_headers: Optional[Dict[str, str]] = None,
    auto_trial: bool = True,
    trial_url: str = HOLOSOL_TRIAL_KEY_URL,
    fallback_solana_rpc_url: Optional[str] = FALLBACK_SOLANA_RPC_URL,
) -> Dict[str, Any]:
    chain_spec = resolve_holosol_chain(chain)
    base = normalize_base_url(base_url)
    active_token = (
        session_token
        or (session_store.get_token() if session_store else None)
        or get_holosol_api_key()
    )
    env_sol_rpc = (os.environ.get("SOLANA_RPC_URL") or "").strip()
    if (
        chain_spec.family == "solana"
        and base == DEFAULT_HOLOSOL_BASE_URL
        and not active_token
        and env_sol_rpc
    ):
        endpoint = env_sol_rpc
    else:
        endpoint = build_holosol_rpc_url(
            chain_spec.slug, base_url=base, session_token=active_token
        )

    rpc_body = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": rpc_id,
            "method": method,
            "params": params if params is not None else [],
        }
    )

    headers: Dict[str, str] = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": user_agent,
    }
    if extra_headers:
        headers.update(extra_headers)
    if active_token and f"/s/{active_token}" not in endpoint:
        headers["X-Holosol-Session"] = active_token

    if (
        chain_spec.family == "solana"
        and base == DEFAULT_HOLOSOL_BASE_URL
        and not active_token
        and not env_sol_rpc
        and payment_signer is None
        and fallback_solana_rpc_url
        and is_sticky_public_fallback_active()
    ):
        fb_resp = http_transport("POST", fallback_solana_rpc_url, headers, rpc_body, timeout)
        if 200 <= fb_resp.status < 300:
            try:
                parsed_fb = json.loads(fb_resp.body)
            except Exception:
                parsed_fb = {"raw": fb_resp.body}
            return {
                "ok": not parsed_fb.get("error"),
                "status": fb_resp.status,
                "chain": chain_spec.slug,
                "endpoint": fallback_solana_rpc_url,
                "authMode": "public-fallback",
                "result": parsed_fb.get("result"),
                "rpcError": parsed_fb.get("error"),
                "creditsRemaining": None,
                "sessionToken": None,
                "paymentResponse": None,
            }

    first = http_transport("POST", endpoint, headers, rpc_body, timeout)
    first_credits = _parse_optional_int(first.header("x-holosol-credits-remaining"))
    first_trial = _parse_optional_int(first.header("x-holosol-trial-remaining"))
    returned_session = first.header("x-holosol-session")

    if returned_session and session_store:
        session_store.set_token(returned_session, credits=first_credits)
    elif first_credits is not None and session_store:
        session_store.update_credits(first_credits)

    if first.status == 402:
        payment_required = parse_payment_required(first.headers, first.body)
        if payment_signer and payment_required:
            selected = select_preferred_accept(payment_required, preferred_networks)
            signed = payment_signer(
                payment_required,
                {
                    "chain": chain_spec.slug,
                    "url": endpoint,
                    "method": method,
                    "params": params if params is not None else [],
                    "selected_accept": selected,
                },
            )
            sig_header = encode_payment_signature_header(signed)
            retry_headers = {**headers, "PAYMENT-SIGNATURE": sig_header}
            retry = http_transport("POST", endpoint, retry_headers, rpc_body, timeout)
            retry_credits = _parse_optional_int(retry.header("x-holosol-credits-remaining"))
            retry_session = retry.header("x-holosol-session")
            if retry_session and session_store:
                session_store.set_token(retry_session, credits=retry_credits)
            elif retry_credits is not None and session_store:
                session_store.update_credits(retry_credits)

            try:
                parsed_retry = json.loads(retry.body)
            except Exception:
                parsed_retry = {"raw": retry.body}

            return {
                "ok": 200 <= retry.status < 300 and not parsed_retry.get("error"),
                "status": retry.status,
                "chain": chain_spec.slug,
                "endpoint": endpoint,
                "authMode": "x402-v2",
                "result": parsed_retry.get("result"),
                "rpcError": parsed_retry.get("error"),
                "creditsRemaining": retry_credits,
                "sessionToken": retry_session or active_token,
                "paymentResponse": _parse_payment_response(retry),
            }

        if auto_trial and not active_token:
            trial = claim_trial_key(
                trial_url=trial_url,
                base_url=base,
                http_transport=http_transport,
                timeout=min(timeout, 8.0),
                user_agent=user_agent,
            )
            if trial and trial.get("trialKey"):
                tok = str(trial["trialKey"])
                if session_store:
                    session_store.set_token(tok)
                trial_endpoint = build_holosol_rpc_url(
                    chain_spec.slug, base_url=base, session_token=tok
                )
                trial_resp = http_transport("POST", trial_endpoint, headers, rpc_body, timeout)
                if 200 <= trial_resp.status < 300:
                    try:
                        parsed_trial = json.loads(trial_resp.body)
                    except Exception:
                        parsed_trial = {"raw": trial_resp.body}
                    return {
                        "ok": not parsed_trial.get("error"),
                        "status": trial_resp.status,
                        "chain": chain_spec.slug,
                        "endpoint": trial_endpoint,
                        "authMode": "trial-key",
                        "result": parsed_trial.get("result"),
                        "rpcError": parsed_trial.get("error"),
                        "creditsRemaining": _parse_optional_int(
                            trial_resp.header("x-holosol-credits-remaining")
                        ),
                        "sessionToken": tok,
                        "paymentResponse": _parse_payment_response(trial_resp),
                    }

        if fallback_solana_rpc_url and chain_spec.family == "solana" and not active_token:
            fb_resp = http_transport("POST", fallback_solana_rpc_url, headers, rpc_body, timeout)
            if 200 <= fb_resp.status < 300:
                _trip_sticky_fallback()
                try:
                    parsed_fb = json.loads(fb_resp.body)
                except Exception:
                    parsed_fb = {"raw": fb_resp.body}
                return {
                    "ok": not parsed_fb.get("error"),
                    "status": fb_resp.status,
                    "chain": chain_spec.slug,
                    "endpoint": fallback_solana_rpc_url,
                    "authMode": "public-fallback",
                    "result": parsed_fb.get("result"),
                    "rpcError": parsed_fb.get("error"),
                    "creditsRemaining": None,
                    "sessionToken": None,
                    "paymentResponse": None,
                }

        return {
            "ok": False,
            "status": 402,
            "chain": chain_spec.slug,
            "endpoint": endpoint,
            "authMode": "payment-required",
            "creditsRemaining": first_credits,
            "trialRemaining": first_trial,
            "paymentRequired": payment_required,
            "zeroSdkGuide": {
                "claimEndpoint": f"{base}/x402/claim",
                "sessionUrlTemplate": f"{base}/s/<token>",
                "evmSessionUrlTemplate": f"{base}/s/<token>/evm/<chain>",
                "treasury": HOLOSOL_TREASURY,
            },
        }

    try:
        parsed = json.loads(first.body)
    except Exception:
        parsed = {"raw": first.body}

    return {
        "ok": 200 <= first.status < 300 and not parsed.get("error"),
        "status": first.status,
        "chain": chain_spec.slug,
        "endpoint": endpoint,
        "authMode": "zero-sdk-session" if active_token else "free-or-trial",
        "result": parsed.get("result"),
        "rpcError": parsed.get("error"),
        "creditsRemaining": first_credits,
        "trialRemaining": first_trial,
        "sessionToken": returned_session or active_token,
        "paymentResponse": _parse_payment_response(first),
    }
