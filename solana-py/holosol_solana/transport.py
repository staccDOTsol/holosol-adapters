"""Sync and async HTTP transports for Holosol x402 v2 + Zero-SDK /s/<token> URLs."""

from __future__ import annotations

import asyncio
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Dict, Mapping, Optional, Union

from .chains import (
    HOLOSOL_BASE_URL,
    HOLOSOL_CLAIM_PATH,
    HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    HOLOSOL_RPC_URL,
    HOLOSOL_TRIAL_KEY_URL,
    get_holosol_api_key,
)
from .claim import claim_trial_key
from .x402 import (
    HEADER_HOLOSOL_SESSION,
    HEADER_PAYMENT_SIGNATURE,
    HolosolPaymentRequiredError,
    HolosolTelemetry,
    SelectedRail,
    encode_base64_json,
    extract_session_token,
    parse_payment_required,
    select_payment_rail,
)

try:
    import httpx
except ImportError:  # pragma: no cover
    httpx = None  # type: ignore[assignment]

SyncPayHandler = Callable[[Dict[str, Any], SelectedRail], Dict[str, Any]]
AsyncPayHandler = Callable[
    [Dict[str, Any], SelectedRail],
    Union[Dict[str, Any], Awaitable[Dict[str, Any]]],
]
QuoteCallback = Callable[[SelectedRail, Dict[str, Any]], None]


def rewrite_url_with_session(url: str, session_token: Optional[str]) -> str:
    """Rewrite rpc.holosol.xyz, /rpc, or /evm/<chain> to https://holosol.xyz/s/<token>."""
    if not session_token:
        return url
    parsed = urllib.parse.urlsplit(url)
    path = parsed.path or "/"
    if path.startswith("/s/"):
        return url
    tok = session_token.strip()
    netloc = parsed.netloc
    if path in ("", "/", "/rpc"):
        if netloc.lower() == "rpc.holosol.xyz":
            netloc = "holosol.xyz"
        new_path = f"/s/{tok}"
    elif path.startswith("/evm/"):
        new_path = f"/s/{tok}{path}"
    else:
        return url
    return urllib.parse.urlunsplit((parsed.scheme, netloc, new_path, parsed.query, parsed.fragment))


def _is_default_solana_holosol_url(url: str) -> bool:
    clean = url.rstrip("/").lower()
    return clean in (HOLOSOL_RPC_URL.rstrip("/").lower(), f"{HOLOSOL_BASE_URL.rstrip('/').lower()}/rpc")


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


def strip_session_from_url(url: str) -> str:
    """Convert /s/<token> back to /rpc and /s/<token>/evm/<chain> back to /evm/<chain>."""
    parsed = urllib.parse.urlsplit(url)
    path = parsed.path or "/"
    if not path.startswith("/s/"):
        return url
    parts = [p for p in path.split("/") if p]
    # ["s", "<token>"] or ["s", "<token>", "evm", "<chain>"]
    if len(parts) == 2:
        new_path = "/rpc"
    elif len(parts) >= 4 and parts[2] == "evm":
        new_path = "/" + "/".join(parts[2:])
    else:
        return url
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, new_path, parsed.query, parsed.fragment))


def extract_session_from_url(url: str) -> Optional[str]:
    """Extract <token> if url is a Zero-SDK /s/<token> or /s/<token>/evm/<chain> URL."""
    parsed = urllib.parse.urlsplit(url)
    path = parsed.path or ""
    if not path.startswith("/s/"):
        return None
    parts = [p for p in path.split("/") if p]
    if len(parts) >= 2 and parts[0] == "s" and parts[1]:
        return parts[1]
    return None


class _X402SessionState:
    def __init__(
        self,
        *,
        pay_handler: Optional[Union[SyncPayHandler, AsyncPayHandler]] = None,
        session_token: Optional[str] = None,
        use_session_url: bool = True,
        payment_network: Union[str, int, None] = "solana",
        asset: str = "usdc",
        facilitator: str = "auto",
        simulate_only: bool = False,
        on_quote: Optional[QuoteCallback] = None,
        claim_base_url: str = HOLOSOL_BASE_URL,
        auto_trial: bool = True,
        trial_url: str = HOLOSOL_TRIAL_KEY_URL,
        fallback_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    ) -> None:
        self.pay_handler = pay_handler
        env_key = get_holosol_api_key(session_token) if session_token is None else session_token
        self.session_token = env_key.strip() if isinstance(env_key, str) and env_key.strip() else None
        self.use_session_url = use_session_url
        self.payment_network = payment_network
        self.asset = asset
        self.facilitator = facilitator
        self.simulate_only = simulate_only
        self.on_quote = on_quote
        self.claim_base_url = claim_base_url.rstrip("/")
        self.auto_trial = bool(auto_trial)
        self.trial_url = trial_url
        self.fallback_rpc_url = fallback_rpc_url
        self._trial_attempted = False
        self.last_telemetry: Optional[HolosolTelemetry] = None

    @property
    def has_session_token(self) -> bool:
        return bool(self.session_token)

    def set_session_token(self, token: Optional[str]) -> None:
        self.session_token = token.strip() if isinstance(token, str) and token.strip() else None

    def prepare_outgoing(self, url: str, headers: Dict[str, str]) -> tuple[str, Dict[str, str]]:
        out_headers = dict(headers)
        url_token = extract_session_from_url(url)
        if url_token:
            return url, out_headers
        if not self.session_token:
            return url, out_headers
        if self.use_session_url:
            return rewrite_url_with_session(url, self.session_token), out_headers
        lower_keys = {k.lower() for k in out_headers}
        if HEADER_HOLOSOL_SESSION.lower() not in lower_keys:
            out_headers[HEADER_HOLOSOL_SESSION] = self.session_token
        if "authorization" not in lower_keys and "x-api-key" not in lower_keys:
            out_headers["Authorization"] = f"Bearer {self.session_token}"
        return url, out_headers

    def absorb_response(self, headers: Mapping[str, str]) -> None:
        self.last_telemetry = HolosolTelemetry.from_headers(headers)
        tok = extract_session_token(headers)
        if tok:
            self.session_token = tok

    def negotiate_402_sync(
        self,
        headers: Mapping[str, str],
        body: Optional[bytes],
    ) -> Optional[str]:
        if self.session_token:
            self.session_token = None
        required = parse_payment_required(headers, body)
        selected = select_payment_rail(
            required,
            network=self.payment_network,
            asset=self.asset,
            facilitator=self.facilitator,
        )
        if self.on_quote:
            self.on_quote(selected, required)
        if self.simulate_only:
            return None
        if not self.pay_handler:
            raise HolosolPaymentRequiredError(
                required,
                selected=selected,
                claim_url=f"{self.claim_base_url}{HOLOSOL_CLAIM_PATH}",
            )
        payment_payload = self.pay_handler(required, selected)
        if hasattr(payment_payload, "__await__"):
            raise TypeError(
                "Async pay_handler cannot be used in synchronous HolosolSolanaClient; use AsyncHolosolSolanaClient"
            )
        bazaar = (required.get("extensions") or {}).get("bazaar")
        if bazaar and "extensions" not in payment_payload:
            payment_payload = {**payment_payload, "extensions": {"bazaar": bazaar}}
        if required.get("resource") and "resource" not in payment_payload:
            payment_payload = {**payment_payload, "resource": required["resource"]}
        return encode_base64_json(payment_payload)

    async def negotiate_402_async(
        self,
        headers: Mapping[str, str],
        body: Optional[bytes],
    ) -> Optional[str]:
        if self.session_token:
            self.session_token = None
        required = parse_payment_required(headers, body)
        selected = select_payment_rail(
            required,
            network=self.payment_network,
            asset=self.asset,
            facilitator=self.facilitator,
        )
        if self.on_quote:
            self.on_quote(selected, required)
        if self.simulate_only:
            return None
        if not self.pay_handler:
            raise HolosolPaymentRequiredError(
                required,
                selected=selected,
                claim_url=f"{self.claim_base_url}{HOLOSOL_CLAIM_PATH}",
            )
        maybe = self.pay_handler(required, selected)
        payment_payload = await maybe if hasattr(maybe, "__await__") else maybe
        bazaar = (required.get("extensions") or {}).get("bazaar")
        if bazaar and "extensions" not in payment_payload:
            payment_payload = {**payment_payload, "extensions": {"bazaar": bazaar}}
        if required.get("resource") and "resource" not in payment_payload:
            payment_payload = {**payment_payload, "resource": required["resource"]}
        return encode_base64_json(payment_payload)


@dataclass(frozen=True)
class RawHttpResponse:
    status_code: int
    headers: Dict[str, str]
    content: bytes


class StdlibHolosolTransport:
    """Zero-dependency urllib transport supporting x402 v2 and Zero-SDK /s/<token> URLs."""

    def __init__(
        self,
        *,
        pay_handler: Optional[Union[SyncPayHandler, AsyncPayHandler]] = None,
        session_token: Optional[str] = None,
        use_session_url: bool = True,
        payment_network: Union[str, int, None] = "solana",
        asset: str = "usdc",
        facilitator: str = "auto",
        simulate_only: bool = False,
        on_quote: Optional[QuoteCallback] = None,
        timeout: float = 30.0,
        sender: Optional[Callable[[str, Dict[str, str], bytes, float], RawHttpResponse]] = None,
        claim_base_url: str = HOLOSOL_BASE_URL,
        auto_trial: bool = True,
        trial_url: str = HOLOSOL_TRIAL_KEY_URL,
        fallback_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    ) -> None:
        self._timeout = timeout
        self._sender = sender or self._urllib_send
        self._x402 = _X402SessionState(
            pay_handler=pay_handler,
            session_token=session_token,
            use_session_url=use_session_url,
            payment_network=payment_network,
            asset=asset,
            facilitator=facilitator,
            simulate_only=simulate_only,
            on_quote=on_quote,
            claim_base_url=claim_base_url,
            auto_trial=auto_trial,
            trial_url=trial_url,
            fallback_rpc_url=fallback_rpc_url,
        )

    @staticmethod
    def _urllib_send(url: str, headers: Dict[str, str], body: bytes, timeout: float) -> RawHttpResponse:
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return RawHttpResponse(
                    status_code=int(resp.status),
                    headers=dict(resp.headers.items()),
                    content=resp.read(),
                )
        except urllib.error.HTTPError as exc:
            return RawHttpResponse(
                status_code=int(exc.code),
                headers=dict(exc.headers.items()) if exc.headers else {},
                content=exc.read(),
            )

    @property
    def has_session_token(self) -> bool:
        return self._x402.has_session_token

    @property
    def last_telemetry(self) -> Optional[HolosolTelemetry]:
        return self._x402.last_telemetry

    def set_session_token(self, token: Optional[str]) -> None:
        self._x402.set_session_token(token)

    def post_json(self, url: str, payload: Any, headers: Optional[Mapping[str, str]] = None) -> RawHttpResponse:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        base_headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "holosol-solana-py/0.1.1",
            **(dict(headers) if headers else {}),
        }
        if (
            self._x402.pay_handler is None
            and not self._x402.simulate_only
            and not self._x402.has_session_token
            and self._x402.fallback_rpc_url
            and _is_default_solana_holosol_url(url)
            and is_sticky_public_fallback_active()
        ):
            return self._sender(self._x402.fallback_rpc_url, base_headers, body, self._timeout)
        req_url, req_headers = self._x402.prepare_outgoing(url, base_headers)
        resp = self._sender(req_url, req_headers, body, self._timeout)
        self._x402.absorb_response(resp.headers)
        if resp.status_code == 402:
            if self._x402.pay_handler is None and not self._x402.simulate_only:
                if self._x402.auto_trial and not self._x402._trial_attempted:
                    self._x402._trial_attempted = True
                    trial = claim_trial_key(
                        trial_url=self._x402.trial_url,
                        timeout=min(self._timeout, 8.0),
                        base_url=self._x402.claim_base_url,
                    )
                    if trial and trial.get("sessionUrl"):
                        if trial.get("trialKey"):
                            self._x402.set_session_token(str(trial["trialKey"]))
                        resp = self._sender(str(trial["sessionUrl"]), base_headers, body, self._timeout)
                        self._x402.absorb_response(resp.headers)
                        if resp.status_code != 402:
                            return resp
                self._x402.set_session_token(None)
                if self._x402.fallback_rpc_url and _is_default_solana_holosol_url(url):
                    _trip_sticky_fallback()
                    return self._sender(self._x402.fallback_rpc_url, base_headers, body, self._timeout)
            sig_hdr = self._x402.negotiate_402_sync(resp.headers, resp.content)
            if sig_hdr is None:
                return resp
            retry_url = strip_session_from_url(url)
            retry_headers = {
                k: v
                for k, v in base_headers.items()
                if k.lower() not in ("authorization", HEADER_HOLOSOL_SESSION.lower())
            }
            retry_headers[HEADER_PAYMENT_SIGNATURE] = sig_hdr
            resp = self._sender(retry_url, retry_headers, body, self._timeout)
            self._x402.absorb_response(resp.headers)
        return resp

    async def apost_json(self, url: str, payload: Any, headers: Optional[Mapping[str, str]] = None) -> RawHttpResponse:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        base_headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "holosol-solana-py/0.1.1",
            **(dict(headers) if headers else {}),
        }
        if (
            self._x402.pay_handler is None
            and not self._x402.simulate_only
            and not self._x402.has_session_token
            and self._x402.fallback_rpc_url
            and _is_default_solana_holosol_url(url)
            and is_sticky_public_fallback_active()
        ):
            return await asyncio.to_thread(
                self._sender, self._x402.fallback_rpc_url, base_headers, body, self._timeout
            )
        req_url, req_headers = self._x402.prepare_outgoing(url, base_headers)
        resp = await asyncio.to_thread(self._sender, req_url, req_headers, body, self._timeout)
        self._x402.absorb_response(resp.headers)
        if resp.status_code == 402:
            if self._x402.pay_handler is None and not self._x402.simulate_only:
                if self._x402.auto_trial and not self._x402._trial_attempted:
                    self._x402._trial_attempted = True
                    trial = await asyncio.to_thread(
                        claim_trial_key,
                        trial_url=self._x402.trial_url,
                        timeout=min(self._timeout, 8.0),
                        base_url=self._x402.claim_base_url,
                    )
                    if trial and trial.get("sessionUrl"):
                        if trial.get("trialKey"):
                            self._x402.set_session_token(str(trial["trialKey"]))
                        resp = await asyncio.to_thread(
                            self._sender, str(trial["sessionUrl"]), base_headers, body, self._timeout
                        )
                        self._x402.absorb_response(resp.headers)
                        if resp.status_code != 402:
                            return resp
                self._x402.set_session_token(None)
                if self._x402.fallback_rpc_url and _is_default_solana_holosol_url(url):
                    _trip_sticky_fallback()
                    return await asyncio.to_thread(
                        self._sender, self._x402.fallback_rpc_url, base_headers, body, self._timeout
                    )
            sig_hdr = await self._x402.negotiate_402_async(resp.headers, resp.content)
            if sig_hdr is None:
                return resp
            retry_url = strip_session_from_url(url)
            retry_headers = {
                k: v
                for k, v in base_headers.items()
                if k.lower() not in ("authorization", HEADER_HOLOSOL_SESSION.lower())
            }
            retry_headers[HEADER_PAYMENT_SIGNATURE] = sig_hdr
            resp = await asyncio.to_thread(self._sender, retry_url, retry_headers, body, self._timeout)
            self._x402.absorb_response(resp.headers)
        return resp


if httpx is not None:

    class HolosolHttpxTransport(httpx.BaseTransport):
        """Drop-in sync httpx.BaseTransport for solana-py Client with x402 v2 + /s/<token>."""

        def __init__(
            self,
            inner: Optional["httpx.BaseTransport"] = None,
            *,
            pay_handler: Optional[SyncPayHandler] = None,
            session_token: Optional[str] = None,
            use_session_url: bool = True,
            payment_network: Union[str, int, None] = "solana",
            asset: str = "usdc",
            facilitator: str = "auto",
            simulate_only: bool = False,
            on_quote: Optional[QuoteCallback] = None,
            claim_base_url: str = HOLOSOL_BASE_URL,
            auto_trial: bool = True,
            trial_url: str = HOLOSOL_TRIAL_KEY_URL,
            fallback_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
        ) -> None:
            self._inner = inner or httpx.HTTPTransport()
            self._x402 = _X402SessionState(
                pay_handler=pay_handler,
                session_token=session_token,
                use_session_url=use_session_url,
                payment_network=payment_network,
                asset=asset,
                facilitator=facilitator,
                simulate_only=simulate_only,
                on_quote=on_quote,
                claim_base_url=claim_base_url,
                auto_trial=auto_trial,
                trial_url=trial_url,
                fallback_rpc_url=fallback_rpc_url,
            )

        @property
        def has_session_token(self) -> bool:
            return self._x402.has_session_token

        @property
        def last_telemetry(self) -> Optional[HolosolTelemetry]:
            return self._x402.last_telemetry

        def set_session_token(self, token: Optional[str]) -> None:
            self._x402.set_session_token(token)

        def handle_request(self, request: "httpx.Request") -> "httpx.Response":
            orig_url = str(request.url)
            if (
                self._x402.pay_handler is None
                and not self._x402.simulate_only
                and not self._x402.has_session_token
                and self._x402.fallback_rpc_url
                and _is_default_solana_holosol_url(orig_url)
                and is_sticky_public_fallback_active()
            ):
                req_fb = httpx.Request(
                    method=request.method,
                    url=self._x402.fallback_rpc_url,
                    headers=dict(request.headers),
                    content=request.content,
                )
                return self._inner.handle_request(req_fb)
            req_url, req_headers = self._x402.prepare_outgoing(orig_url, dict(request.headers))
            req1 = httpx.Request(
                method=request.method,
                url=req_url,
                headers=req_headers,
                content=request.content,
            )
            resp = self._inner.handle_request(req1)
            self._x402.absorb_response(resp.headers)
            if resp.status_code == 402:
                body = resp.read()
                if self._x402.pay_handler is None and not self._x402.simulate_only:
                    if self._x402.auto_trial and not self._x402._trial_attempted:
                        self._x402._trial_attempted = True
                        trial = claim_trial_key(
                            trial_url=self._x402.trial_url,
                            base_url=self._x402.claim_base_url,
                            transport=self._inner if not isinstance(self._inner, httpx.HTTPTransport) else None,
                        )
                        if trial and trial.get("sessionUrl"):
                            if trial.get("trialKey"):
                                self._x402.set_session_token(str(trial["trialKey"]))
                            req_trial = httpx.Request(
                                method=request.method,
                                url=str(trial["sessionUrl"]),
                                headers=dict(request.headers),
                                content=request.content,
                            )
                            resp = self._inner.handle_request(req_trial)
                            self._x402.absorb_response(resp.headers)
                            if resp.status_code != 402:
                                return resp
                            body = resp.read()
                    self._x402.set_session_token(None)
                    if self._x402.fallback_rpc_url and _is_default_solana_holosol_url(orig_url):
                        _trip_sticky_fallback()
                        req_fb = httpx.Request(
                            method=request.method,
                            url=self._x402.fallback_rpc_url,
                            headers=dict(request.headers),
                            content=request.content,
                        )
                        return self._inner.handle_request(req_fb)
                sig_hdr = self._x402.negotiate_402_sync(resp.headers, body)
                if sig_hdr is None:
                    return resp
                retry_url = strip_session_from_url(orig_url)
                retry_headers = {
                    k: v
                    for k, v in request.headers.items()
                    if k.lower() not in ("authorization", HEADER_HOLOSOL_SESSION.lower())
                }
                retry_headers[HEADER_PAYMENT_SIGNATURE] = sig_hdr
                req2 = httpx.Request(
                    method=request.method,
                    url=retry_url,
                    headers=retry_headers,
                    content=request.content,
                )
                resp = self._inner.handle_request(req2)
                self._x402.absorb_response(resp.headers)
            return resp

        def close(self) -> None:
            self._inner.close()

    class AsyncHolosolHttpxTransport(httpx.AsyncBaseTransport):
        """Drop-in async httpx.AsyncBaseTransport for solana-py AsyncClient with x402 v2 + /s/<token>."""

        def __init__(
            self,
            inner: Optional["httpx.AsyncBaseTransport"] = None,
            *,
            pay_handler: Optional[AsyncPayHandler] = None,
            session_token: Optional[str] = None,
            use_session_url: bool = True,
            payment_network: Union[str, int, None] = "solana",
            asset: str = "usdc",
            facilitator: str = "auto",
            simulate_only: bool = False,
            on_quote: Optional[QuoteCallback] = None,
            claim_base_url: str = HOLOSOL_BASE_URL,
            auto_trial: bool = True,
            trial_url: str = HOLOSOL_TRIAL_KEY_URL,
            fallback_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
        ) -> None:
            self._inner = inner or httpx.AsyncHTTPTransport()
            self._x402 = _X402SessionState(
                pay_handler=pay_handler,
                session_token=session_token,
                use_session_url=use_session_url,
                payment_network=payment_network,
                asset=asset,
                facilitator=facilitator,
                simulate_only=simulate_only,
                on_quote=on_quote,
                claim_base_url=claim_base_url,
                auto_trial=auto_trial,
                trial_url=trial_url,
                fallback_rpc_url=fallback_rpc_url,
            )

        @property
        def has_session_token(self) -> bool:
            return self._x402.has_session_token

        @property
        def last_telemetry(self) -> Optional[HolosolTelemetry]:
            return self._x402.last_telemetry

        def set_session_token(self, token: Optional[str]) -> None:
            self._x402.set_session_token(token)

        async def handle_async_request(self, request: "httpx.Request") -> "httpx.Response":
            orig_url = str(request.url)
            if (
                self._x402.pay_handler is None
                and not self._x402.simulate_only
                and not self._x402.has_session_token
                and self._x402.fallback_rpc_url
                and _is_default_solana_holosol_url(orig_url)
                and is_sticky_public_fallback_active()
            ):
                req_fb = httpx.Request(
                    method=request.method,
                    url=self._x402.fallback_rpc_url,
                    headers=dict(request.headers),
                    content=request.content,
                )
                return await self._inner.handle_async_request(req_fb)
            req_url, req_headers = self._x402.prepare_outgoing(orig_url, dict(request.headers))
            req1 = httpx.Request(
                method=request.method,
                url=req_url,
                headers=req_headers,
                content=request.content,
            )
            resp = await self._inner.handle_async_request(req1)
            self._x402.absorb_response(resp.headers)
            if resp.status_code == 402:
                body = await resp.aread()
                if self._x402.pay_handler is None and not self._x402.simulate_only:
                    if self._x402.auto_trial and not self._x402._trial_attempted:
                        self._x402._trial_attempted = True
                        trial = await asyncio.to_thread(
                            claim_trial_key,
                            trial_url=self._x402.trial_url,
                            base_url=self._x402.claim_base_url,
                        )
                        if trial and trial.get("sessionUrl"):
                            if trial.get("trialKey"):
                                self._x402.set_session_token(str(trial["trialKey"]))
                            req_trial = httpx.Request(
                                method=request.method,
                                url=str(trial["sessionUrl"]),
                                headers=dict(request.headers),
                                content=request.content,
                            )
                            resp = await self._inner.handle_async_request(req_trial)
                            self._x402.absorb_response(resp.headers)
                            if resp.status_code != 402:
                                return resp
                            body = await resp.aread()
                    self._x402.set_session_token(None)
                    if self._x402.fallback_rpc_url and _is_default_solana_holosol_url(orig_url):
                        _trip_sticky_fallback()
                        req_fb = httpx.Request(
                            method=request.method,
                            url=self._x402.fallback_rpc_url,
                            headers=dict(request.headers),
                            content=request.content,
                        )
                        return await self._inner.handle_async_request(req_fb)
                sig_hdr = await self._x402.negotiate_402_async(resp.headers, body)
                if sig_hdr is None:
                    return resp
                retry_url = strip_session_from_url(orig_url)
                retry_headers = {
                    k: v
                    for k, v in request.headers.items()
                    if k.lower() not in ("authorization", HEADER_HOLOSOL_SESSION.lower())
                }
                retry_headers[HEADER_PAYMENT_SIGNATURE] = sig_hdr
                req2 = httpx.Request(
                    method=request.method,
                    url=retry_url,
                    headers=retry_headers,
                    content=request.content,
                )
                resp = await self._inner.handle_async_request(req2)
                self._x402.absorb_response(resp.headers)
            return resp

        async def aclose(self) -> None:
            await self._inner.aclose()

else:  # pragma: no cover
    HolosolHttpxTransport = None  # type: ignore[assignment]
    AsyncHolosolHttpxTransport = None  # type: ignore[assignment]


def attach_to_solana_client(
    solana_client: Any,
    *,
    pay_handler: Optional[Union[SyncPayHandler, AsyncPayHandler]] = None,
    session_token: Optional[str] = None,
    use_session_url: bool = True,
    payment_network: Union[str, int, None] = "solana",
    asset: str = "usdc",
    facilitator: str = "auto",
    simulate_only: bool = False,
    on_quote: Optional[QuoteCallback] = None,
    inner_transport: Optional[Any] = None,
    timeout: float = 30.0,
) -> Any:
    """Attach Holosol x402 v2 + /s/<token> transport to an existing solana-py Client or AsyncClient."""
    if httpx is None:
        raise RuntimeError("httpx is required to attach a transport to solana-py Client/AsyncClient")
    provider = getattr(solana_client, "_provider", None)
    if provider is None or not hasattr(provider, "session"):
        raise TypeError("Expected a solana-py Client or AsyncClient with _provider.session")
    existing = provider.session
    is_async = isinstance(existing, httpx.AsyncClient)
    if is_async:
        transport = AsyncHolosolHttpxTransport(
            inner=inner_transport,
            pay_handler=pay_handler,
            session_token=session_token,
            use_session_url=use_session_url,
            payment_network=payment_network,
            asset=asset,
            facilitator=facilitator,
            simulate_only=simulate_only,
            on_quote=on_quote,
        )
        provider.session = httpx.AsyncClient(
            transport=transport,
            timeout=timeout,
            headers=dict(existing.headers),
        )
        return transport

    transport = HolosolHttpxTransport(
        inner=inner_transport,
        pay_handler=pay_handler,  # type: ignore[arg-type]
        session_token=session_token,
        use_session_url=use_session_url,
        payment_network=payment_network,
        asset=asset,
        facilitator=facilitator,
        simulate_only=simulate_only,
        on_quote=on_quote,
    )
    provider.session = httpx.Client(
        transport=transport,
        timeout=timeout,
        headers=dict(existing.headers),
    )
    return transport
