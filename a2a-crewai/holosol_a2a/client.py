"""Holosol A2A Agent Card auto-discovery client with x402 v2 and Zero-SDK /x402/claim support."""

from __future__ import annotations

import base64
import json
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple, Union

from .catalog import (
    DEFAULT_BASE_URL,
    FALLBACK_SOLANA_RPC_URL,
    HOLOSOL_TRIAL_KEY_URL,
    default_chains,
    default_zero_sdk,
    estimate_batch_credits,
    estimate_rpc_credits,
    get_holosol_api_key,
    parse_agent_card,
    resolve_chain,
)
from .models import (
    AgentCard,
    ChainSpec,
    ClaimError,
    DiscoveryError,
    HolosolRpcError,
    PaymentRequiredDetails,
    PaymentRequiredError,
    PricingSpec,
    RpcResponse,
    SessionClaimResult,
    ZeroSdkSpec,
)

USER_AGENT = "holosol-a2a-crewai/0.1.1 (+https://holosol.xyz)"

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


@dataclass(frozen=True)
class HttpResponse:
    """Minimal HTTP response returned by an injectable transport."""

    status_code: int
    headers: Dict[str, str]
    body: bytes

    def header(self, name: str, default: Optional[str] = None) -> Optional[str]:
        target = name.lower()
        for k, v in self.headers.items():
            if k.lower() == target:
                return v
        return default

    def json(self) -> Any:
        if not self.body:
            return None
        return json.loads(self.body.decode("utf-8"))

    def text(self) -> str:
        return self.body.decode("utf-8", errors="replace")


HttpTransport = Callable[[str, str, Dict[str, str], Optional[bytes], float], HttpResponse]
PaymentSigner = Callable[[PaymentRequiredDetails, Dict[str, Any]], Optional[Union[str, Dict[str, Any]]]]


def default_urllib_transport(
    method: str,
    url: str,
    headers: Dict[str, str],
    body: Optional[bytes],
    timeout: float,
) -> HttpResponse:
    """Zero-dependency HTTP transport backed by Python stdlib urllib.request."""
    req = urllib.request.Request(url=url, data=body, headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp_headers = {k: v for k, v in resp.headers.items()}
            return HttpResponse(
                status_code=int(resp.getcode()),
                headers=resp_headers,
                body=resp.read(),
            )
    except urllib.error.HTTPError as err:
        try:
            resp_headers = {k: v for k, v in err.headers.items()} if err.headers else {}
            err_body = err.read() if hasattr(err, "read") else b""
            code = int(err.code)
        finally:
            err.close()
        return HttpResponse(
            status_code=code,
            headers=resp_headers,
            body=err_body,
        )
    except urllib.error.URLError as err:
        raise HolosolRpcError(f"Network error contacting {url}: {err.reason}") from err


def decode_x402_header(raw_value: Optional[str]) -> Optional[Dict[str, Any]]:
    """Decode a base64-encoded (or raw JSON) x402 PAYMENT-REQUIRED / PAYMENT-RESPONSE header."""
    if not raw_value:
        return None
    val = raw_value.strip()
    if not val:
        return None
    if val.startswith("{"):
        try:
            parsed = json.loads(val)
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None
    padded = val + "=" * (-len(val) % 4)
    for decoder in (base64.b64decode, base64.urlsafe_b64decode):
        try:
            raw_bytes = decoder(padded.encode("ascii"))
            parsed = json.loads(raw_bytes.decode("utf-8"))
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            continue
    return None


def encode_x402_header(payload: Union[str, Dict[str, Any]]) -> str:
    """Encode a dict payload as compact base64 JSON for PAYMENT-SIGNATURE, or pass through strings."""
    if isinstance(payload, str):
        return payload.strip()
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


def _safe_float(val: Optional[str]) -> Optional[float]:
    if val is None:
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _safe_int(val: Optional[str]) -> Optional[int]:
    if val is None:
        return None
    try:
        return int(float(val))
    except (TypeError, ValueError):
        return None


def _extract_token_from_url(url: str) -> Optional[str]:
    marker = "/s/"
    idx = url.find(marker)
    if idx == -1:
        return None
    rest = url[idx + len(marker) :]
    token = rest.split("/", 1)[0].split("?", 1)[0].strip()
    return token or None


class HolosolA2AClient:
    """Python A2A Agent Card auto-discovery client for Holosol 14-chain SuperRPC.

    Supports:
    - A2A Agent Card discovery from `/.well-known/agent-card.json` (fallback `/.well-known/agent.json`)
    - x402 manifest discovery from `/.well-known/x402.json`
    - Zero-SDK plain-URL session claiming via `POST /x402/claim` -> `/s/<token>` & `/s/<token>/evm/<chain>`
    - Automatic x402 v2 402-challenge -> `PAYMENT-SIGNATURE` -> `PAYMENT-RESPONSE` flow
    - 5-call free read dev trial and `X-Holosol-Credits-Remaining` / `X-Holosol-Trial-Remaining` tracking
    - All 14 chains (Solana + 13 EVM chains including Robinhood Chain 4663) and 100x+ uncapped methods
    """

    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        *,
        session_token: Optional[str] = None,
        prefer_plain_session_url: bool = True,
        payment_signer: Optional[PaymentSigner] = None,
        auto_cache_payment_session: bool = True,
        card_ttl_seconds: float = 300.0,
        timeout: float = 30.0,
        default_headers: Optional[Dict[str, str]] = None,
        http_transport: Optional[HttpTransport] = None,
        auto_trial: bool = True,
        trial_url: str = HOLOSOL_TRIAL_KEY_URL,
        fallback_solana_rpc_url: Optional[str] = FALLBACK_SOLANA_RPC_URL,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        env_tok = get_holosol_api_key() if session_token is None else session_token
        self.session_token = env_tok.strip() if env_tok else None
        self.prefer_plain_session_url = prefer_plain_session_url
        self.payment_signer = payment_signer
        self.auto_cache_payment_session = auto_cache_payment_session
        self.card_ttl_seconds = card_ttl_seconds
        self.timeout = timeout
        self.default_headers = dict(default_headers or {})
        self._transport: HttpTransport = http_transport or default_urllib_transport
        self.auto_trial = bool(auto_trial)
        self.trial_url = trial_url
        self.fallback_solana_rpc_url = fallback_solana_rpc_url
        self._trial_attempted = False

        self._agent_card: Optional[AgentCard] = None
        self._card_fetched_at: float = 0.0
        self._x402_manifest: Optional[Dict[str, Any]] = None
        self._rpc_id: int = 0
        self.last_credits_remaining: Optional[float] = None
        self.last_trial_remaining: Optional[int] = None

    def _next_id(self) -> int:
        self._rpc_id += 1
        return self._rpc_id

    def claim_trial_key(self, *, trial_url: Optional[str] = None) -> Optional[Dict[str, Any]]:
        """Lazily claim a 1-call free Holosol starter trial key via POST /api/trial-key (never called on import)."""
        url = trial_url or self.trial_url
        try:
            resp = self._request("POST", url, json_body={})
        except Exception:
            return None
        if resp.status_code != 200:
            return None
        try:
            parsed = resp.json()
        except Exception:
            return None
        if not isinstance(parsed, dict):
            return None
        trial_key = str(parsed.get("trialKey") or parsed.get("sessionToken") or "").strip()
        session_url = str(parsed.get("sessionUrl") or "").strip()
        if not session_url and trial_key:
            session_url = f"{self.base_url}/s/{trial_key}"
        if not trial_key and "/s/" in session_url:
            trial_key = session_url.split("/s/", 1)[1].split("/", 1)[0].strip()
        if not session_url:
            return None
        out = dict(parsed)
        out["sessionUrl"] = session_url
        if trial_key:
            out["trialKey"] = trial_key
        return out

    def _request(
        self,
        method: str,
        url: str,
        *,
        headers: Optional[Dict[str, str]] = None,
        json_body: Any = None,
    ) -> HttpResponse:
        req_headers: Dict[str, str] = {
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        }
        req_headers.update(self.default_headers)
        if headers:
            req_headers.update(headers)

        body_bytes: Optional[bytes] = None
        if json_body is not None:
            body_bytes = json.dumps(json_body, separators=(",", ":")).encode("utf-8")
            req_headers.setdefault("Content-Type", "application/json")

        return self._transport(method.upper(), url, req_headers, body_bytes, self.timeout)

    # ------------------------------------------------------------------
    # A2A Agent Card & x402 Discovery
    # ------------------------------------------------------------------

    def discover(self, force_refresh: bool = False) -> AgentCard:
        """Auto-discover and cache the Holosol A2A Agent Card from /.well-known/agent-card.json."""
        now = time.monotonic()
        if (
            not force_refresh
            and self._agent_card is not None
            and (now - self._card_fetched_at) < self.card_ttl_seconds
        ):
            return self._agent_card

        candidate_paths = (
            "/.well-known/agent-card.json",
            "/.well-known/agent.json",
        )
        errors: List[str] = []
        for path in candidate_paths:
            url = f"{self.base_url}{path}"
            resp = self._request("GET", url)
            if resp.status_code == 200:
                try:
                    payload = resp.json()
                    card = parse_agent_card(
                        payload,
                        source_url=url,
                        fallback_base_url=self.base_url,
                    )
                except Exception as exc:
                    errors.append(f"{url}: invalid JSON/schema ({exc})")
                    continue
                self._agent_card = card
                self._card_fetched_at = now
                return card
            errors.append(f"{url}: HTTP {resp.status_code}")

        raise DiscoveryError(f"Failed to discover Holosol A2A Agent Card: {'; '.join(errors)}")

    @property
    def agent_card(self) -> Optional[AgentCard]:
        """Return the cached AgentCard if already discovered, without triggering network I/O."""
        return self._agent_card

    def discover_x402(self, force_refresh: bool = False) -> Dict[str, Any]:
        """Fetch the x402 v2 discovery manifest linked by the A2A Agent Card."""
        if not force_refresh and self._x402_manifest is not None:
            return self._x402_manifest

        manifest_url = f"{self.base_url}/.well-known/x402.json"
        if self._agent_card and self._agent_card.authentication.x402_manifest:
            manifest_url = self._agent_card.authentication.x402_manifest

        resp = self._request("GET", manifest_url)
        if resp.status_code != 200:
            raise DiscoveryError(
                f"Failed to fetch x402 manifest at {manifest_url}: HTTP {resp.status_code}"
            )
        try:
            data = resp.json()
        except Exception as exc:
            raise DiscoveryError(f"Invalid JSON in x402 manifest {manifest_url}: {exc}") from exc
        if not isinstance(data, dict):
            raise DiscoveryError(f"Expected JSON object in x402 manifest {manifest_url}")
        self._x402_manifest = data
        return data

    def _active_chains(self) -> List[ChainSpec]:
        if self._agent_card is not None:
            return list(self._agent_card.chains)
        return default_chains(self.base_url)

    def _active_zero_sdk(self) -> ZeroSdkSpec:
        if self._agent_card is not None:
            return self._agent_card.zero_sdk
        return default_zero_sdk(self.base_url)

    def _active_pricing(self) -> PricingSpec:
        if self._agent_card is not None:
            return self._agent_card.live_pricing
        return PricingSpec()

    def list_chains(self, family: Optional[str] = None, discover_if_needed: bool = False) -> List[ChainSpec]:
        """List supported chains (all 14 by default, or filtered by 'solana' / 'evm')."""
        if discover_if_needed and self._agent_card is None:
            self.discover()
        chains = self._active_chains()
        if family:
            fam = family.strip().lower()
            return [c for c in chains if c.family == fam]
        return chains

    def get_chain(self, chain_ref: Union[str, int]) -> ChainSpec:
        """Resolve a chain slug, alias, CAIP-2 string, or chain ID to its ChainSpec."""
        return resolve_chain(chain_ref, self._active_chains())

    def resolve_rpc_url(
        self,
        chain_ref: Union[str, int],
        *,
        session_token: Optional[str] = None,
        use_session_url: Optional[bool] = None,
        bare_metal: bool = False,
    ) -> str:
        """Build the RPC URL for any of the 14 chains, using plain /s/<token> URLs when active."""
        chain = self.get_chain(chain_ref)
        token = session_token if session_token is not None else self.session_token
        plain_url_enabled = (
            self.prefer_plain_session_url if use_session_url is None else use_session_url
        )

        if token and plain_url_enabled and not bare_metal:
            zero = self._active_zero_sdk()
            if chain.family == "solana":
                return zero.session_url_template.replace("{token}", token).replace(":token", token)
            return (
                zero.evm_session_url_template.replace("{token}", token)
                .replace(":token", token)
                .replace("{chain}", chain.slug)
                .replace(":chain", chain.slug)
            )

        if bare_metal and chain.bare_metal_endpoint:
            return chain.bare_metal_endpoint
        return chain.rpc_endpoint

    # ------------------------------------------------------------------
    # Zero-SDK Plain-URL Session Claim (/x402/claim -> /s/<token>)
    # ------------------------------------------------------------------

    def claim_session(
        self,
        chain: Union[str, int],
        tx_hash: str,
        *,
        activate: bool = True,
        extra_fields: Optional[Dict[str, Any]] = None,
    ) -> SessionClaimResult:
        """Claim a universal Zero-SDK plain-URL session via POST /x402/claim.

        Works for all 14 chains (native gas token, USDC, USDT, USDG, and NOFLOWERS on Elysium).
        Sets `self.session_token` automatically when `activate=True`, unlocking plain
        `/s/<token>` (Solana) and `/s/<token>/evm/<chain>` (all 13 EVM chains) URLs.
        """
        chain_spec = self.get_chain(chain)
        tx = tx_hash.strip()
        if not tx:
            raise ValueError("tx_hash / txSig must be a non-empty transaction signature or hash")

        zero = self._active_zero_sdk()
        payload: Dict[str, Any] = {"chain": chain_spec.slug}
        if chain_spec.family == "solana":
            payload["txSig"] = tx
        else:
            payload["txHash"] = tx
        if extra_fields:
            payload.update(extra_fields)

        resp = self._request("POST", zero.claim_endpoint, json_body=payload)
        try:
            data = resp.json()
        except Exception:
            data = {"raw": resp.text()}

        if resp.status_code not in (200, 201):
            err_msg = (
                data.get("error") or data.get("message")
                if isinstance(data, dict)
                else resp.text()
            )
            raise ClaimError(
                f"POST {zero.claim_endpoint} failed with HTTP {resp.status_code}: {err_msg}",
                status_code=resp.status_code,
                body=data,
            )

        if not isinstance(data, dict):
            raise ClaimError(
                f"Unexpected non-object response from {zero.claim_endpoint}",
                status_code=resp.status_code,
                body=data,
            )

        token = (
            data.get("token")
            or data.get("sessionToken")
            or data.get("session_token")
            or _extract_token_from_url(
                str(data.get("solanaUrl") or data.get("rpcUrl") or data.get("url") or "")
            )
        )
        if not token or not isinstance(token, str):
            raise ClaimError(
                "Claim response did not include a session token or /s/<token> URL",
                status_code=resp.status_code,
                body=data,
            )

        solana_url = str(
            data.get("solanaUrl")
            or data.get("url")
            or zero.session_url_template.replace("{token}", token).replace(":token", token)
        )
        evm_template = str(
            data.get("evmUrlTemplate")
            or zero.evm_session_url_template.replace("{token}", token).replace(":token", token)
        )

        evm_urls: Dict[str, str] = {}
        raw_evm_urls = data.get("evmUrls") or data.get("evmEndpoints")
        if isinstance(raw_evm_urls, dict):
            for k, v in raw_evm_urls.items():
                evm_urls[str(k).lower()] = str(v)
        for c in self._active_chains():
            if c.family == "evm" and c.slug not in evm_urls:
                evm_urls[c.slug] = evm_template.replace("{chain}", c.slug).replace(":chain", c.slug)

        credits_granted = _safe_float(
            str(data.get("creditsGranted") if data.get("creditsGranted") is not None else data.get("credits"))
            if (data.get("creditsGranted") is not None or data.get("credits") is not None)
            else None
        )
        credits_remaining = _safe_float(
            str(data.get("creditsRemaining"))
            if data.get("creditsRemaining") is not None
            else (
                resp.header("X-Holosol-Credits-Remaining")
                or (str(credits_granted) if credits_granted is not None else None)
            )
        )
        usd_credited = _safe_float(
            str(data.get("usdCredited") if data.get("usdCredited") is not None else data.get("usdValue"))
            if (data.get("usdCredited") is not None or data.get("usdValue") is not None)
            else None
        )

        result = SessionClaimResult(
            token=token,
            chain=chain_spec.slug,
            tx_hash=tx,
            solana_url=solana_url,
            evm_url_template=evm_template,
            evm_urls=evm_urls,
            credits_granted=credits_granted,
            credits_remaining=credits_remaining,
            usd_credited=usd_credited,
            asset=str(data["asset"]) if data.get("asset") is not None else None,
            expires_at=str(data["expiresAt"]) if data.get("expiresAt") is not None else None,
            raw=data,
        )

        if activate:
            self.session_token = token
        if credits_remaining is not None:
            self.last_credits_remaining = credits_remaining
        return result

    def set_session_token(self, token: Optional[str]) -> None:
        """Manually set or clear the active Zero-SDK / Bearer session token."""
        self.session_token = token.strip() if token else None

    # ------------------------------------------------------------------
    # JSON-RPC Execution (Zero-SDK /s/<token>, Bearer, Free Trial, x402 v2)
    # ------------------------------------------------------------------

    def _parse_402(self, resp: HttpResponse, chain: ChainSpec, method: str) -> PaymentRequiredDetails:
        raw_header = resp.header("PAYMENT-REQUIRED")
        decoded_header = decode_x402_header(raw_header)
        try:
            body_json = resp.json()
            if not isinstance(body_json, dict):
                body_json = {}
        except Exception:
            body_json = {}

        src = decoded_header or body_json
        extensions = dict(src.get("extensions") or body_json.get("extensions") or {})
        dyn = extensions.get("dynamicPricing") if isinstance(extensions.get("dynamicPricing"), dict) else {}

        error_msg = (
            str(src.get("error"))
            if isinstance(src.get("error"), str)
            else (
                str(body_json["error"].get("message"))
                if isinstance(body_json.get("error"), dict) and body_json["error"].get("message")
                else "Payment required"
            )
        )

        zero = self._active_zero_sdk()
        agent_guide = (
            extensions.get("agentGuide")
            if isinstance(extensions.get("agentGuide"), dict)
            else (body_json.get("agentGuide") if isinstance(body_json.get("agentGuide"), dict) else {})
        )
        zero_hint = (
            dict(agent_guide["zeroSdkPlainUrl"])
            if isinstance(agent_guide.get("zeroSdkPlainUrl"), dict)
            else zero.to_dict()
        )
        zero_hint.setdefault("claimEndpoint", zero.claim_endpoint)
        zero_hint.setdefault(
            "examplePayload",
            {"chain": chain.slug, "txSig": "<sig>"}
            if chain.family == "solana"
            else {"chain": chain.slug, "txHash": "0x..."},
        )

        return PaymentRequiredDetails(
            x402_version=int(src.get("x402Version") or body_json.get("x402Version") or 2),
            error=error_msg,
            resource=dict(src.get("resource") or body_json.get("resource") or {}),
            accepts=list(src.get("accepts") or body_json.get("accepts") or []),
            extensions=extensions,
            credits_required=_safe_float(
                resp.header("X-Holosol-Credits-Required")
                or (str(dyn["creditsRequired"]) if dyn.get("creditsRequired") is not None else None)
            ),
            fee_usd=_safe_float(
                resp.header("X-Holosol-Fee-Usd")
                or (str(dyn["feePerCallUsd"]) if dyn.get("feePerCallUsd") is not None else None)
            ),
            usd_per_credit=_safe_float(
                resp.header("X-Holosol-Price-Usd-Per-Credit")
                or (str(dyn["liveUsdPerCredit"]) if dyn.get("liveUsdPerCredit") is not None else None)
            ),
            usage_mult=_safe_float(resp.header("X-Holosol-Usage-Mult")),
            caller_mult=_safe_float(resp.header("X-Holosol-Caller-Mult")),
            zero_sdk_claim_hint=zero_hint,
            raw_header=raw_header,
            raw_body=body_json,
        )

    def _build_rpc_response(
        self,
        resp: HttpResponse,
        *,
        chain: ChainSpec,
        method: str,
        endpoint: str,
        auth_mode: str,
        is_batch: bool = False,
    ) -> RpcResponse:
        if resp.status_code >= 400:
            raise HolosolRpcError(
                f"HTTP {resp.status_code} from {endpoint}: {resp.text()[:300]}",
                status_code=resp.status_code,
            )

        try:
            parsed = resp.json()
        except Exception as exc:
            raise HolosolRpcError(
                f"Invalid JSON-RPC response from {endpoint}: {exc}",
                status_code=resp.status_code,
            ) from exc

        if not is_batch:
            if isinstance(parsed, dict) and parsed.get("error") is not None:
                err_obj = parsed["error"]
                if isinstance(err_obj, dict):
                    raise HolosolRpcError(
                        str(err_obj.get("message") or "JSON-RPC error"),
                        code=err_obj.get("code"),
                        status_code=resp.status_code,
                        data=err_obj.get("data"),
                    )
                raise HolosolRpcError(str(err_obj), status_code=resp.status_code)
            result_val = parsed.get("result") if isinstance(parsed, dict) else parsed
        else:
            result_val = parsed

        payment_resp = decode_x402_header(resp.header("PAYMENT-RESPONSE"))
        credits_remaining = _safe_float(resp.header("X-Holosol-Credits-Remaining"))
        credits_charged = _safe_float(resp.header("X-Holosol-Credits-Charged"))
        trial_remaining = _safe_int(resp.header("X-Holosol-Trial-Remaining"))
        auto_chunks = _safe_int(resp.header("X-Holosol-Auto-Chunks"))

        session_token_received: Optional[str] = None
        if isinstance(payment_resp, dict):
            st = payment_resp.get("sessionToken") or payment_resp.get("session_token")
            if isinstance(st, str) and st.strip():
                session_token_received = st.strip()
                if self.auto_cache_payment_session and not self.session_token:
                    self.session_token = session_token_received

        if credits_remaining is not None:
            self.last_credits_remaining = credits_remaining
        if trial_remaining is not None:
            self.last_trial_remaining = trial_remaining

        return RpcResponse(
            chain=chain.slug,
            method=method,
            endpoint=endpoint,
            status_code=resp.status_code,
            result=result_val,
            raw_json=parsed,
            headers=dict(resp.headers),
            auth_mode=auth_mode,
            payment_response=payment_resp,
            credits_remaining=credits_remaining,
            credits_charged=credits_charged,
            trial_remaining=trial_remaining,
            auto_chunks=auto_chunks,
            session_token_received=session_token_received,
        )

    def _execute_jsonrpc(
        self,
        chain_ref: Union[str, int],
        payload: Any,
        method_label: str,
        *,
        is_batch: bool = False,
        session_token: Optional[str] = None,
        use_session_url: Optional[bool] = None,
        payment_signature: Optional[Union[str, Dict[str, Any]]] = None,
        force_402: bool = False,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> RpcResponse:
        chain = self.get_chain(chain_ref)
        token = session_token if session_token is not None else self.session_token
        plain_url = self.prefer_plain_session_url if use_session_url is None else use_session_url

        endpoint = self.resolve_rpc_url(
            chain.slug,
            session_token=token,
            use_session_url=plain_url,
        )

        req_headers: Dict[str, str] = {}
        auth_mode = "free_or_trial"
        if token:
            if plain_url:
                auth_mode = "session_url"
            else:
                req_headers["Authorization"] = f"Bearer {token}"
                auth_mode = "bearer"

        if payment_signature is not None:
            req_headers["PAYMENT-SIGNATURE"] = encode_x402_header(payment_signature)
            auth_mode = "x402_v2"

        if force_402:
            req_headers["X-Holosol-Force-402"] = "1"

        if extra_headers:
            req_headers.update(extra_headers)

        if (
            self.payment_signer is None
            and payment_signature is None
            and not force_402
            and not token
            and self.fallback_solana_rpc_url
            and chain.family == "solana"
            and is_sticky_public_fallback_active()
        ):
            fb_resp = self._request("POST", self.fallback_solana_rpc_url, headers=extra_headers, json_body=payload)
            return self._build_rpc_response(
                fb_resp,
                chain=chain,
                method=method_label,
                endpoint=self.fallback_solana_rpc_url,
                auth_mode="public_fallback",
                is_batch=is_batch,
            )

        resp = self._request("POST", endpoint, headers=req_headers, json_body=payload)

        if resp.status_code == 402:
            if (
                self.payment_signer is None
                and payment_signature is None
                and not force_402
            ):
                if self.auto_trial and not self._trial_attempted:
                    self._trial_attempted = True
                    trial = self.claim_trial_key()
                    if trial and trial.get("trialKey"):
                        tok = str(trial["trialKey"])
                        self.session_token = tok
                        trial_endpoint = (
                            f"{self.base_url}/s/{tok}"
                            if chain.family == "solana"
                            else f"{self.base_url}/s/{tok}/evm/{chain.slug}"
                        )
                        trial_resp = self._request("POST", trial_endpoint, headers=extra_headers, json_body=payload)
                        if trial_resp.status_code != 402:
                            return self._build_rpc_response(
                                trial_resp,
                                chain=chain,
                                method=method_label,
                                endpoint=trial_endpoint,
                                auth_mode="trial_session_url",
                                is_batch=is_batch,
                            )
                if self.fallback_solana_rpc_url and chain.family == "solana":
                    self.session_token = None
                    _trip_sticky_fallback()
                    fb_resp = self._request("POST", self.fallback_solana_rpc_url, headers=extra_headers, json_body=payload)
                    if 200 <= fb_resp.status_code < 300:
                        return self._build_rpc_response(
                            fb_resp,
                            chain=chain,
                            method=method_label,
                            endpoint=self.fallback_solana_rpc_url,
                            auth_mode="public_fallback",
                            is_batch=is_batch,
                        )
            details = self._parse_402(resp, chain, method_label)
            if self.payment_signer is not None and payment_signature is None:
                signed = self.payment_signer(
                    details,
                    {
                        "chain": chain.slug,
                        "endpoint": endpoint,
                        "method": method_label,
                        "payload": payload,
                    },
                )
                if signed is not None:
                    retry_headers = dict(req_headers)
                    retry_headers.pop("X-Holosol-Force-402", None)
                    retry_headers["PAYMENT-SIGNATURE"] = encode_x402_header(signed)
                    retry_endpoint = chain.rpc_endpoint
                    retry_resp = self._request(
                        "POST",
                        retry_endpoint,
                        headers=retry_headers,
                        json_body=payload,
                    )
                    if retry_resp.status_code == 402:
                        raise PaymentRequiredError(self._parse_402(retry_resp, chain, method_label))
                    return self._build_rpc_response(
                        retry_resp,
                        chain=chain,
                        method=method_label,
                        endpoint=retry_endpoint,
                        auth_mode="x402_v2",
                        is_batch=is_batch,
                    )
            raise PaymentRequiredError(details)

        return self._build_rpc_response(
            resp,
            chain=chain,
            method=method_label,
            endpoint=endpoint,
            auth_mode=auth_mode,
            is_batch=is_batch,
        )

    def rpc_call(
        self,
        chain: Union[str, int],
        method: str,
        params: Optional[Any] = None,
        *,
        session_token: Optional[str] = None,
        use_session_url: Optional[bool] = None,
        payment_signature: Optional[Union[str, Dict[str, Any]]] = None,
        force_402: bool = False,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> RpcResponse:
        """Execute a single JSON-RPC 2.0 call on any of the 14 Holosol chains."""
        payload = {
            "jsonrpc": "2.0",
            "id": self._next_id(),
            "method": method,
            "params": [] if params is None else params,
        }
        return self._execute_jsonrpc(
            chain,
            payload,
            method,
            is_batch=False,
            session_token=session_token,
            use_session_url=use_session_url,
            payment_signature=payment_signature,
            force_402=force_402,
            extra_headers=extra_headers,
        )

    def rpc_batch(
        self,
        chain: Union[str, int],
        calls: Sequence[Tuple[str, Any]],
        *,
        session_token: Optional[str] = None,
        use_session_url: Optional[bool] = None,
        payment_signature: Optional[Union[str, Dict[str, Any]]] = None,
    ) -> RpcResponse:
        """Execute a JSON-RPC 2.0 batch (up to 500 items per Holosol uncapped limit)."""
        if not calls:
            raise ValueError("Batch calls must not be empty")
        max_items = int(
            self._active_pricing()
            .uncapped_methods.get("jsonRpcBatch", {})
            .get("maxItems", 500)
        )
        if len(calls) > max_items:
            raise ValueError(f"Batch length {len(calls)} exceeds Holosol limit of {max_items}")

        payload = [
            {
                "jsonrpc": "2.0",
                "id": self._next_id(),
                "method": m,
                "params": [] if p is None else p,
            }
            for m, p in calls
        ]
        return self._execute_jsonrpc(
            chain,
            payload,
            f"batch({len(calls)})",
            is_batch=True,
            session_token=session_token,
            use_session_url=use_session_url,
            payment_signature=payment_signature,
        )

    # ------------------------------------------------------------------
    # Free Probes & 100x+ Uncapped Convenience Helpers
    # ------------------------------------------------------------------

    def probe_chain(self, chain: Union[str, int]) -> RpcResponse:
        """Execute the chain's zero-cost free probe (`getVersion` on Solana, `eth_chainId` on EVM)."""
        spec = self.get_chain(chain)
        return self.rpc_call(spec.slug, spec.free_probe_method, [])

    def get_multiple_accounts(
        self,
        pubkeys: Sequence[str],
        *,
        encoding: str = "base64",
        commitment: Optional[str] = None,
    ) -> RpcResponse:
        """Solana auto-chunked getMultipleAccounts supporting up to 10,000 pubkeys."""
        max_keys = int(
            self._active_pricing()
            .uncapped_methods.get("getMultipleAccounts", {})
            .get("maxKeys", 10000)
        )
        if not pubkeys:
            raise ValueError("pubkeys must not be empty")
        if len(pubkeys) > max_keys:
            raise ValueError(f"pubkeys length {len(pubkeys)} exceeds Holosol limit of {max_keys}")
        opts: Dict[str, Any] = {"encoding": encoding}
        if commitment:
            opts["commitment"] = commitment
        return self.rpc_call("solana", "getMultipleAccounts", [list(pubkeys), opts])

    def get_signature_statuses(
        self,
        signatures: Sequence[str],
        *,
        search_transaction_history: bool = False,
    ) -> RpcResponse:
        """Solana auto-chunked getSignatureStatuses supporting up to 10,000 signatures."""
        max_sigs = int(
            self._active_pricing()
            .uncapped_methods.get("getSignatureStatuses", {})
            .get("maxSignatures", 10000)
        )
        if not signatures:
            raise ValueError("signatures must not be empty")
        if len(signatures) > max_sigs:
            raise ValueError(
                f"signatures length {len(signatures)} exceeds Holosol limit of {max_sigs}"
            )
        return self.rpc_call(
            "solana",
            "getSignatureStatuses",
            [list(signatures), {"searchTransactionHistory": search_transaction_history}],
        )

    def get_signatures_for_address(
        self,
        address: str,
        *,
        limit: int = 1000,
        before: Optional[str] = None,
        until: Optional[str] = None,
    ) -> RpcResponse:
        """Solana auto-paginated getSignaturesForAddress supporting limit up to 10,000."""
        max_limit = int(
            self._active_pricing()
            .uncapped_methods.get("getSignaturesForAddress", {})
            .get("maxLimit", 10000)
        )
        if limit < 1 or limit > max_limit:
            raise ValueError(f"limit must be between 1 and {max_limit}")
        opts: Dict[str, Any] = {"limit": limit}
        if before:
            opts["before"] = before
        if until:
            opts["until"] = until
        return self.rpc_call("solana", "getSignaturesForAddress", [address, opts])

    def get_blocks(self, start_slot: int, end_slot: int) -> RpcResponse:
        """Solana auto-split getBlocks supporting spans up to 5,000,000 slots."""
        max_span = int(
            self._active_pricing()
            .uncapped_methods.get("getBlocks", {})
            .get("maxSlotSpan", 5000000)
        )
        if end_slot < start_slot:
            raise ValueError("end_slot must be >= start_slot")
        if (end_slot - start_slot) > max_span:
            raise ValueError(
                f"slot span {end_slot - start_slot} exceeds Holosol limit of {max_span}"
            )
        return self.rpc_call("solana", "getBlocks", [int(start_slot), int(end_slot)])

    def eth_get_logs(
        self,
        chain: Union[str, int],
        from_block: Union[int, str],
        to_block: Union[int, str],
        *,
        address: Optional[Union[str, Sequence[str]]] = None,
        topics: Optional[Sequence[Any]] = None,
    ) -> RpcResponse:
        """13-chain EVM auto-split eth_getLogs supporting ranges up to 500,000 blocks."""
        spec = self.get_chain(chain)
        if spec.family != "evm":
            raise ValueError(f"eth_getLogs requires an EVM chain, got '{spec.slug}'")

        def _fmt_block(b: Union[int, str]) -> Tuple[str, Optional[int]]:
            if isinstance(b, int):
                return hex(b), b
            s = b.strip()
            if s.lower().startswith("0x"):
                return s, int(s, 16)
            if s.isdigit():
                n = int(s, 10)
                return hex(n), n
            return s, None

        fb_hex, fb_int = _fmt_block(from_block)
        tb_hex, tb_int = _fmt_block(to_block)
        max_span = int(
            self._active_pricing()
            .uncapped_methods.get("eth_getLogs", {})
            .get("maxBlockSpan", 500000)
        )
        if fb_int is not None and tb_int is not None:
            if tb_int < fb_int:
                raise ValueError("to_block must be >= from_block")
            if (tb_int - fb_int) > max_span:
                raise ValueError(
                    f"block span {tb_int - fb_int} exceeds Holosol limit of {max_span}"
                )

        flt: Dict[str, Any] = {"fromBlock": fb_hex, "toBlock": tb_hex}
        if address is not None:
            flt["address"] = list(address) if isinstance(address, (list, tuple)) else address
        if topics is not None:
            flt["topics"] = list(topics)
        return self.rpc_call(spec.slug, "eth_getLogs", [flt])

    # ------------------------------------------------------------------
    # Cost Estimation & A2A Task Helpers
    # ------------------------------------------------------------------

    def estimate_cost(self, method: str, params: Optional[Any] = None) -> Dict[str, Any]:
        """Estimate Holosol credits and USD cost using the discovered live Agent Card pricing."""
        return estimate_rpc_credits(method, params, self._active_pricing())

    def estimate_batch_cost(self, calls: Sequence[Tuple[str, Any]]) -> Dict[str, Any]:
        """Estimate combined credits and USD cost for a JSON-RPC batch."""
        return estimate_batch_credits(calls, self._active_pricing())

    def build_a2a_rpc_task(
        self,
        chain: Union[str, int],
        method: str,
        params: Optional[Any] = None,
        *,
        task_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Construct an A2A-compatible task payload referencing the discovered Holosol Agent Card."""
        spec = self.get_chain(chain)
        skill_id = "solana-x402-rpc" if spec.family == "solana" else "evm-13-chains-x402-rpc"
        rpc_url = self.resolve_rpc_url(spec.slug)
        return {
            "jsonrpc": "2.0",
            "id": task_id or f"holosol-task-{self._next_id()}",
            "method": "tasks/send",
            "params": {
                "skillId": skill_id,
                "metadata": {
                    "agentCard": f"{self.base_url}/.well-known/agent-card.json",
                    "chain": spec.slug,
                    "caip2": spec.caip2,
                    "endpoint": rpc_url,
                    "authSchemes": ["x402-v2", "Bearer", "zero-sdk-plain-url"],
                },
                "message": {
                    "role": "user",
                    "parts": [
                        {
                            "type": "data",
                            "mimeType": "application/json",
                            "data": {
                                "jsonrpc": "2.0",
                                "id": 1,
                                "method": method,
                                "params": [] if params is None else params,
                            },
                        }
                    ],
                },
            },
        }
