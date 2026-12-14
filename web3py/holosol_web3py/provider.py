"""Drop-in web3.py HolosolHTTPProvider with 13 EVM chains, 500k eth_getLogs auto-chunk, x402 v2, and Zero-SDK /x402/claim."""

from __future__ import annotations

import itertools
import json
import threading
import time
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple, Union

from .chains import (
    HOLOSOL_BASE_URL,
    HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    HOLOSOL_TRIAL_KEY_URL,
    ChainSpec,
    get_holosol_api_key,
    get_holosol_evm_url,
    get_holosol_rpc_url,
    parse_holosol_endpoint,
    resolve_chain,
    resolve_evm_chain,
)
from .x402 import (
    HEADER_HOLOSOL_SESSION,
    HEADER_PAYMENT_SIGNATURE,
    ClaimResult,
    HolosolError,
    HolosolResponseMeta,
    HTTPResponse,
    HTTPTransportFn,
    PaymentRequiredError,
    SelectedRail,
    claim_trial_key,
    claim_zero_sdk_session,
    default_urllib_transport,
    encode_base64_json,
    parse_holosol_response_meta,
    parse_payment_required,
    redact_secrets,
    select_payment_rail,
)

DEFAULT_MAX_LOG_BLOCK_RANGE = 500_000
MAX_RPC_BATCH_SIZE = 500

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

_BLOCK_TAGS = frozenset({"latest", "safe", "finalized", "pending"})
_RANGE_ERROR_CODES = frozenset({-32005, -32000, -32602})
_RANGE_ERROR_MARKERS = (
    "query returned more than",
    "block range",
    "exceeds max",
    "too many results",
    "log response size exceeded",
    "max block range",
    "range is too wide",
)

try:  # pragma: no cover - exercised when web3.py is installed
    from web3.providers.rpc import HTTPProvider as _Web3HTTPProvider  # type: ignore[import-not-found]

    _HAS_WEB3 = True
except ImportError:
    try:  # pragma: no cover
        from web3.providers import JSONBaseProvider as _Web3HTTPProvider  # type: ignore[import-not-found]

        _HAS_WEB3 = True
    except ImportError:
        _HAS_WEB3 = False

        class _Web3HTTPProvider:  # type: ignore[no-redef]
            """Minimal zero-dependency stand-in compatible with web3.py provider interface."""

            is_async: bool = False
            middlewares: Tuple[Any, ...] = ()

            def __init__(
                self,
                endpoint_uri: Optional[str] = None,
                request_kwargs: Optional[Dict[str, Any]] = None,
                session: Optional[Any] = None,
            ) -> None:
                self.endpoint_uri = endpoint_uri or ""
                self._request_kwargs = dict(request_kwargs or {})
                self._session = session
                self.request_counter = itertools.count()

            def encode_rpc_request(self, method: str, params: Any) -> bytes:
                rpc_dict = {
                    "jsonrpc": "2.0",
                    "method": str(method),
                    "params": list(params) if isinstance(params, tuple) else (params if params is not None else []),
                    "id": next(self.request_counter),
                }
                return json.dumps(rpc_dict, separators=(",", ":")).encode("utf-8")

            def decode_rpc_response(self, raw_response: bytes) -> Dict[str, Any]:
                text = raw_response.decode("utf-8", errors="replace") if isinstance(raw_response, (bytes, bytearray)) else str(raw_response)
                return json.loads(text)


PayHandlerFn = Callable[[Dict[str, Any], SelectedRail], Dict[str, Any]]
QuoteCallbackFn = Callable[[SelectedRail, Dict[str, Any]], None]


def _parse_block_id(value: Any) -> Union[int, str]:
    if value is None:
        return "latest"
    if isinstance(value, bool):
        raise ValueError(f"Invalid block identifier: {value!r}")
    if isinstance(value, int):
        if value < 0:
            raise ValueError(f"Block number must be non-negative, got {value}")
        return value
    if isinstance(value, str):
        norm = value.strip().lower()
        if norm == "earliest":
            return 0
        if norm in _BLOCK_TAGS:
            return norm
        if norm.startswith("0x"):
            val = int(norm, 16)
            if val < 0:
                raise ValueError(f"Block number must be non-negative, got {value!r}")
            return val
        if norm.isdigit():
            return int(norm)
    raise ValueError(f"Unsupported block identifier: {value!r}")


def _is_range_limit_rpc_error(response: Mapping[str, Any]) -> bool:
    err = response.get("error")
    if not isinstance(err, Mapping):
        return False
    code = err.get("code")
    msg = str(err.get("message") or "").lower()
    if any(marker in msg for marker in _RANGE_ERROR_MARKERS):
        return True
    if code in _RANGE_ERROR_CODES and ("range" in msg or "limit" in msg or "logs" in msg or "size" in msg):
        return True
    return False


def _log_sort_key(entry: Any) -> Tuple[int, int, int]:
    if not isinstance(entry, Mapping):
        return (0, 0, 0)

    def _to_int(v: Any) -> int:
        if isinstance(v, int):
            return v
        if isinstance(v, str):
            s = v.strip().lower()
            if s.startswith("0x"):
                try:
                    return int(s, 16)
                except ValueError:
                    return 0
            if s.isdigit():
                return int(s)
        return 0

    return (
        _to_int(entry.get("blockNumber")),
        _to_int(entry.get("transactionIndex")),
        _to_int(entry.get("logIndex")),
    )


def _iter_block_ranges(from_block: int, to_block: int, max_range: int) -> List[Tuple[int, int]]:
    if max_range < 1:
        raise ValueError("max_log_block_range must be >= 1")
    if from_block > to_block:
        return []
    ranges: List[Tuple[int, int]] = []
    cur = from_block
    while cur <= to_block:
        end = min(cur + max_range - 1, to_block)
        ranges.append((cur, end))
        cur = end + 1
    return ranges


class HolosolHTTPProvider(_Web3HTTPProvider):
    """
    Drop-in Python HTTPProvider for web3.py targeting Holosol SuperRPC.

    Features:
      - All 13 Holosol EVM chains by slug, alias, chainId, hex chainId, or CAIP-2
        (plus direct /s/<token> and /s/<token>/evm/<chain> Zero-SDK URLs).
      - eth_getLogs 500k auto-chunking (passes <= 500,000 block spans straight to
        Holosol's 500k engine and automatically splits wider spans with optional
        adaptive bisection).
      - Full x402 v2 payment negotiation (HTTP 402 PAYMENT-REQUIRED -> pay_handler ->
        PAYMENT-SIGNATURE with Bazaar echo -> cached X-Holosol-Session reuse).
      - Zero-SDK plain-URL session support via session_token or from_claim() across
        all 14 Holosol chains (POST /x402/claim -> /s/<token>/evm/<chain>).
      - Zero heavy runtime dependencies (pure Python stdlib urllib.request; integrates
        automatically with web3.py and optional requests.Session when present).
    """

    def __init__(
        self,
        chain_or_uri: Union[str, int, ChainSpec] = "ethereum",
        *,
        base_url: str = HOLOSOL_BASE_URL,
        session_token: Optional[str] = None,
        use_session_url: bool = True,
        pay_handler: Optional[PayHandlerFn] = None,
        facilitator: str = "auto",
        asset: str = "usdc",
        payment_network: Optional[str] = None,
        max_payment_amount: Optional[int] = None,
        simulate_only: bool = False,
        on_quote: Optional[QuoteCallbackFn] = None,
        auto_chunk_logs: bool = True,
        max_log_block_range: int = DEFAULT_MAX_LOG_BLOCK_RANGE,
        adaptive_log_split: bool = True,
        timeout: float = 30.0,
        headers: Optional[Mapping[str, str]] = None,
        request_kwargs: Optional[Dict[str, Any]] = None,
        session: Optional[Any] = None,
        http_transport: Optional[HTTPTransportFn] = None,
        auto_trial: bool = True,
        trial_url: str = HOLOSOL_TRIAL_KEY_URL,
        fallback_solana_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    ) -> None:
        if max_log_block_range < 1:
            raise ValueError("max_log_block_range must be >= 1")

        self.base_url = base_url.rstrip("/")
        self.chain_spec: Optional[ChainSpec] = None
        env_tok = get_holosol_api_key() if session_token is None else session_token
        self._session_token: Optional[str] = env_tok.strip() if env_tok else None
        self._auto_trial = bool(auto_trial)
        self._trial_url = trial_url
        self._fallback_solana_rpc_url = fallback_solana_rpc_url
        self._trial_attempted = False
        self._use_session_url = bool(use_session_url)
        self._direct_endpoint_uri: str

        if isinstance(chain_or_uri, str) and chain_or_uri.strip().lower().startswith(("http://", "https://")):
            raw_uri = chain_or_uri.strip()
            parsed_chain, parsed_token = parse_holosol_endpoint(raw_uri)
            self.chain_spec = parsed_chain
            if parsed_token and not self._session_token:
                self._session_token = parsed_token
            if parsed_chain is not None:
                root = raw_uri.split("/s/")[0].split("/evm/")[0].split("/rpc")[0].rstrip("/")
                if root:
                    self.base_url = root
                self._direct_endpoint_uri = parsed_chain.rpc_url(base_url=self.base_url)
                if self._session_token and self._use_session_url and "/s/" not in raw_uri:
                    resolved_uri = parsed_chain.session_url(self._session_token, base_url=self.base_url)
                else:
                    resolved_uri = raw_uri
            else:
                self._direct_endpoint_uri = raw_uri
                resolved_uri = raw_uri
        else:
            spec = resolve_chain(chain_or_uri)
            self.chain_spec = spec
            self._direct_endpoint_uri = spec.rpc_url(base_url=self.base_url)
            if self._session_token and self._use_session_url:
                resolved_uri = spec.session_url(self._session_token, base_url=self.base_url)
            else:
                resolved_uri = self._direct_endpoint_uri

        merged_request_kwargs = dict(request_kwargs or {})
        merged_request_kwargs.setdefault("timeout", timeout)

        if _HAS_WEB3:  # pragma: no cover - exercised when web3.py is installed
            try:
                super().__init__(
                    endpoint_uri=resolved_uri,
                    request_kwargs=merged_request_kwargs,
                    session=session,
                )
            except TypeError:
                super().__init__()
                self.endpoint_uri = resolved_uri
        else:
            super().__init__(
                endpoint_uri=resolved_uri,
                request_kwargs=merged_request_kwargs,
                session=session,
            )

        if not hasattr(self, "request_counter"):
            self.request_counter = itertools.count()

        self.endpoint_uri: str = resolved_uri
        self.pay_handler = pay_handler
        self.facilitator = facilitator
        self.asset = asset
        self.payment_network = payment_network
        self.max_payment_amount = max_payment_amount
        self.simulate_only = simulate_only
        self.on_quote = on_quote
        self.auto_chunk_logs = bool(auto_chunk_logs)
        self.max_log_block_range = int(max_log_block_range)
        self.adaptive_log_split = bool(adaptive_log_split)
        self.timeout = float(merged_request_kwargs.get("timeout", timeout))
        self._extra_headers: Dict[str, str] = dict(headers or {})
        self._custom_session = session
        self._http_transport = http_transport

        self.last_meta: HolosolResponseMeta = HolosolResponseMeta()
        self.last_quote: Optional[Tuple[SelectedRail, Dict[str, Any]]] = None
        self.last_claim: Optional[ClaimResult] = None

    @classmethod
    def from_claim(
        cls,
        chain: Union[str, int, ChainSpec],
        tx_hash_or_sig: str,
        *,
        claim_chain: Optional[Union[str, int, ChainSpec]] = None,
        base_url: str = HOLOSOL_BASE_URL,
        timeout: float = 30.0,
        http_transport: Optional[HTTPTransportFn] = None,
        **provider_kwargs: Any,
    ) -> "HolosolHTTPProvider":
        """
        Bootstrap a Zero-SDK Plain-URL provider in one call via POST /x402/claim.

        `claim_chain` defaults to `chain`, or can be any of the 14 Holosol chains
        (for example: pay with SOL/USDC on Solana and query Base or Robinhood).
        """
        target_spec = resolve_chain(chain)
        pay_chain_spec = resolve_chain(claim_chain if claim_chain is not None else target_spec)
        claim = claim_zero_sdk_session(
            pay_chain_spec.slug,
            tx_hash_or_sig,
            base_url=base_url,
            timeout=timeout,
            http_transport=http_transport,
        )
        provider = cls(
            target_spec,
            base_url=base_url,
            session_token=claim.session_token,
            use_session_url=True,
            timeout=timeout,
            http_transport=http_transport,
            **provider_kwargs,
        )
        provider.last_claim = claim
        return provider

    @property
    def has_session_token(self) -> bool:
        return bool(self._session_token)

    @property
    def last_credits_remaining(self) -> Optional[float]:
        return self.last_meta.credits_remaining

    @property
    def last_trial_remaining(self) -> Optional[int]:
        return self.last_meta.trial_remaining

    @property
    def last_payment_response(self) -> Optional[Dict[str, Any]]:
        return self.last_meta.payment_response

    def get_request_headers(self) -> Dict[str, str]:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "holosol-web3py/0.1.1",
        }
        headers.update(self._extra_headers)
        return headers

    def is_connected(self, show_traceback: bool = False) -> bool:
        """Check connectivity using a free 0-credit probe (eth_chainId for EVM, getVersion for Solana)."""
        method = self.chain_spec.free_probe_method if self.chain_spec else "eth_chainId"
        try:
            resp = self.make_request(method, [])
            return isinstance(resp, Mapping) and "result" in resp and "error" not in resp
        except Exception:
            if show_traceback:
                raise
            return False

    def __repr__(self) -> str:
        safe_uri = redact_secrets(self.endpoint_uri)
        slug = self.chain_spec.slug if self.chain_spec else "custom"
        return (
            f"HolosolHTTPProvider(chain={slug!r}, endpoint={safe_uri!r}, "
            f"has_session={self.has_session_token}, max_log_block_range={self.max_log_block_range})"
        )

    def _active_endpoint_uri(self) -> str:
        if self._session_token and self._use_session_url and self.chain_spec is not None:
            return self.chain_spec.session_url(self._session_token, base_url=self.base_url)
        return self.endpoint_uri

    def _post_raw(self, url: str, headers: Mapping[str, str], body: bytes) -> HTTPResponse:
        if self._http_transport is not None:
            return self._http_transport("POST", url, headers, body, self.timeout)
        if self._custom_session is not None:
            resp = self._custom_session.post(url, data=body, headers=dict(headers), timeout=self.timeout)
            return HTTPResponse(
                status_code=int(resp.status_code),
                headers=dict(resp.headers),
                body=bytes(resp.content),
            )
        return default_urllib_transport("POST", url, headers, body, self.timeout)

    def _inject_session_headers(self, headers: Dict[str, str], using_session_url: bool) -> None:
        if not self._session_token or using_session_url:
            return
        lower_keys = {k.lower() for k in headers}
        if HEADER_HOLOSOL_SESSION.lower() not in lower_keys:
            headers[HEADER_HOLOSOL_SESSION] = self._session_token
        if "authorization" not in lower_keys and "x-api-key" not in lower_keys:
            headers["Authorization"] = f"Bearer {self._session_token}"

    def _absorb_meta(self, headers: Mapping[str, str]) -> None:
        meta = parse_holosol_response_meta(headers)
        self.last_meta = meta
        if meta.session_token:
            self._session_token = meta.session_token
            if self._use_session_url and self.chain_spec is not None:
                self.endpoint_uri = self.chain_spec.session_url(meta.session_token, base_url=self.base_url)

    def _send_http_with_x402(self, payload_bytes: bytes) -> HTTPResponse:
        if (
            self.pay_handler is None
            and not self.simulate_only
            and not self._session_token
            and self._fallback_solana_rpc_url
            and self.chain_spec is not None
            and self.chain_spec.family == "solana"
            and is_sticky_public_fallback_active()
        ):
            return self._post_raw(self._fallback_solana_rpc_url, self.get_request_headers(), payload_bytes)
        url = self._active_endpoint_uri()
        using_session_url = "/s/" in url
        headers = self.get_request_headers()
        self._inject_session_headers(headers, using_session_url=using_session_url)

        resp = self._post_raw(url, headers, payload_bytes)
        self._absorb_meta(resp.headers)

        if resp.status_code != 402:
            return resp

        # Stale or exhausted session token: clear it before x402 negotiation.
        if self._session_token:
            self._session_token = None
            if self.chain_spec is not None:
                self.endpoint_uri = self._direct_endpoint_uri

        if self.pay_handler is None and not self.simulate_only:
            if self._auto_trial and not self._trial_attempted:
                self._trial_attempted = True
                trial = claim_trial_key(
                    trial_url=self._trial_url,
                    base_url=self.base_url,
                    timeout=min(self.timeout, 8.0),
                    http_transport=self._http_transport,
                )
                if trial and trial.get("trialKey"):
                    tok = str(trial["trialKey"])
                    self._session_token = tok
                    retry_target = (
                        self.chain_spec.session_url(tok, base_url=self.base_url)
                        if self.chain_spec is not None
                        else str(trial["sessionUrl"])
                    )
                    if self._use_session_url and self.chain_spec is not None:
                        self.endpoint_uri = retry_target
                    trial_resp = self._post_raw(retry_target, self.get_request_headers(), payload_bytes)
                    self._absorb_meta(trial_resp.headers)
                    if trial_resp.status_code != 402:
                        return trial_resp
            if (
                self._fallback_solana_rpc_url
                and self.chain_spec is not None
                and self.chain_spec.family == "solana"
            ):
                self._session_token = None
                _trip_sticky_fallback()
                return self._post_raw(self._fallback_solana_rpc_url, self.get_request_headers(), payload_bytes)

        required = parse_payment_required(resp.headers, resp.body)
        selected = select_payment_rail(
            required,
            network=self.payment_network,
            asset=self.asset,
            facilitator=self.facilitator,
            max_amount=self.max_payment_amount,
        )
        self.last_quote = (selected, required)
        if self.on_quote is not None:
            self.on_quote(selected, required)

        if self.simulate_only:
            raise PaymentRequiredError(
                f"Holosol x402 simulate_only quote: {selected.amount_atomic} atomic "
                f"({selected.network}, facilitator={selected.facilitator_id})",
                required=required,
                selected=selected,
            )

        if self.pay_handler is None:
            raise PaymentRequiredError(
                "Holosol x402: HTTP 402 Payment Required. Configure pay_handler for x402 v2, "
                "or pass session_token / HolosolHTTPProvider.from_claim() for a Zero-SDK /s/<token> URL.",
                required=required,
                selected=selected,
            )

        payment_payload = self.pay_handler(required, selected)
        if not isinstance(payment_payload, Mapping):
            raise PaymentRequiredError(
                "Holosol x402 pay_handler must return a dict PaymentPayload",
                required=required,
                selected=selected,
            )
        payment_dict = dict(payment_payload)
        bazaar = (required.get("extensions") or {}).get("bazaar")
        if bazaar and "extensions" not in payment_dict:
            payment_dict["extensions"] = {"bazaar": bazaar}
        if required.get("resource") and "resource" not in payment_dict:
            payment_dict["resource"] = required["resource"]

        retry_url = self._direct_endpoint_uri if using_session_url else url
        retry_headers = {
            k: v
            for k, v in self.get_request_headers().items()
            if k.lower() not in ("authorization", HEADER_HOLOSOL_SESSION.lower())
        }
        retry_headers[HEADER_PAYMENT_SIGNATURE] = encode_base64_json(payment_dict)

        retry_resp = self._post_raw(retry_url, retry_headers, payload_bytes)
        self._absorb_meta(retry_resp.headers)
        if retry_resp.status_code == 402:
            raise PaymentRequiredError(
                "Holosol x402 payment retry was rejected with HTTP 402",
                required=required,
                selected=selected,
            )
        return retry_resp

    def _send_single_rpc(self, method: str, params: Any) -> Dict[str, Any]:
        req_bytes = self.encode_rpc_request(method, params)
        resp = self._send_http_with_x402(req_bytes)
        if resp.status_code < 200 or resp.status_code >= 300:
            snippet = redact_secrets(resp.body.decode("utf-8", errors="replace")[:300])
            raise HolosolError(f"Holosol RPC HTTP {resp.status_code} for {method}: {snippet}")
        decoded = self.decode_rpc_response(resp.body)
        if not isinstance(decoded, dict):
            raise HolosolError(f"Unexpected non-object JSON-RPC response for {method}")
        return decoded

    def _resolve_block_tag(self, tag: str) -> int:
        if tag == "latest":
            resp = self._send_single_rpc("eth_blockNumber", [])
            if "error" in resp:
                raise HolosolError(f"Failed to resolve latest block via eth_blockNumber: {resp['error']}")
            return int(str(resp["result"]), 16)
        resp = self._send_single_rpc("eth_getBlockByNumber", [tag, False])
        if "error" in resp or not isinstance(resp.get("result"), Mapping):
            raise HolosolError(f"Failed to resolve block tag '{tag}': {resp.get('error')}")
        return int(str(resp["result"]["number"]), 16)

    def _fetch_logs_range(
        self,
        base_filter: Mapping[str, Any],
        from_block: int,
        to_block: int,
    ) -> Tuple[Optional[List[Any]], Optional[Dict[str, Any]]]:
        chunk_filter = dict(base_filter)
        chunk_filter["fromBlock"] = hex(from_block)
        chunk_filter["toBlock"] = hex(to_block)
        resp = self._send_single_rpc("eth_getLogs", [chunk_filter])
        if "error" in resp:
            if self.adaptive_log_split and from_block < to_block and _is_range_limit_rpc_error(resp):
                mid = (from_block + to_block) // 2
                left_logs, left_err = self._fetch_logs_range(base_filter, from_block, mid)
                if left_err is not None:
                    return None, left_err
                right_logs, right_err = self._fetch_logs_range(base_filter, mid + 1, to_block)
                if right_err is not None:
                    return None, right_err
                return (left_logs or []) + (right_logs or []), None
            return None, resp
        result = resp.get("result")
        if not isinstance(result, list):
            return None, resp
        return result, None

    def _make_chunked_get_logs_request(self, params: Any) -> Dict[str, Any]:
        if not isinstance(params, (list, tuple)) or not params or not isinstance(params[0], Mapping):
            return self._send_single_rpc("eth_getLogs", params)

        filter_params = dict(params[0])
        if "blockHash" in filter_params and filter_params["blockHash"] is not None:
            return self._send_single_rpc("eth_getLogs", [filter_params])

        raw_from = filter_params.get("fromBlock")
        raw_to = filter_params.get("toBlock")

        parsed_from = _parse_block_id(raw_from)
        parsed_to = _parse_block_id(raw_to)

        # If fromBlock is a tag like "latest" and toBlock is omitted or the same tag, pass directly (1 block).
        if isinstance(parsed_from, str) and (raw_to is None or parsed_to == parsed_from):
            return self._send_single_rpc("eth_getLogs", [filter_params])

        from_block = self._resolve_block_tag(parsed_from) if isinstance(parsed_from, str) else parsed_from
        to_block = self._resolve_block_tag(parsed_to) if isinstance(parsed_to, str) else parsed_to

        req_id = next(self.request_counter)
        if from_block > to_block:
            return {"jsonrpc": "2.0", "id": req_id, "result": []}

        ranges = _iter_block_ranges(from_block, to_block, self.max_log_block_range)

        # Single window <= 500k: send straight through to Holosol's 500k engine in 1 call.
        if len(ranges) == 1:
            logs, err_resp = self._fetch_logs_range(filter_params, from_block, to_block)
            if err_resp is not None:
                return err_resp
            return {"jsonrpc": "2.0", "id": req_id, "result": logs or []}

        merged: List[Any] = []
        for start_blk, end_blk in ranges:
            chunk_logs, err_resp = self._fetch_logs_range(filter_params, start_blk, end_blk)
            if err_resp is not None:
                return err_resp
            if chunk_logs:
                merged.extend(chunk_logs)

        merged.sort(key=_log_sort_key)
        return {"jsonrpc": "2.0", "id": req_id, "result": merged}

    def get_logs_chunked(
        self,
        filter_params: Mapping[str, Any],
        *,
        max_block_range: Optional[int] = None,
    ) -> List[Any]:
        """Convenience helper returning the merged log list for an eth_getLogs filter."""
        prev_auto = self.auto_chunk_logs
        prev_range = self.max_log_block_range
        try:
            self.auto_chunk_logs = True
            if max_block_range is not None:
                if max_block_range < 1:
                    raise ValueError("max_block_range must be >= 1")
                self.max_log_block_range = int(max_block_range)
            resp = self._make_chunked_get_logs_request([dict(filter_params)])
        finally:
            self.auto_chunk_logs = prev_auto
            self.max_log_block_range = prev_range

        if "error" in resp:
            raise HolosolError(f"eth_getLogs error: {resp['error']}")
        return list(resp.get("result") or [])

    def make_request(self, method: Any, params: Any) -> Dict[str, Any]:
        """web3.py Provider.make_request implementation with x402 v2 and 500k eth_getLogs auto-chunk."""
        method_str = str(method)
        if self.auto_chunk_logs and method_str == "eth_getLogs":
            return self._make_chunked_get_logs_request(params)
        return self._send_single_rpc(method_str, params)

    def make_batch_request(
        self,
        batch_requests: Sequence[Tuple[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Execute a JSON-RPC 2.0 batch (automatically chunked at Holosol's 500-item batch ceiling)."""
        if not batch_requests:
            return []
        all_results: List[Dict[str, Any]] = []
        for idx in range(0, len(batch_requests), MAX_RPC_BATCH_SIZE):
            window = batch_requests[idx : idx + MAX_RPC_BATCH_SIZE]
            payload = [
                {
                    "jsonrpc": "2.0",
                    "method": str(m),
                    "params": list(p) if isinstance(p, tuple) else (p if p is not None else []),
                    "id": next(self.request_counter),
                }
                for m, p in window
            ]
            req_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            resp = self._send_http_with_x402(req_bytes)
            if resp.status_code < 200 or resp.status_code >= 300:
                snippet = redact_secrets(resp.body.decode("utf-8", errors="replace")[:300])
                raise HolosolError(f"Holosol batch RPC HTTP {resp.status_code}: {snippet}")
            decoded = json.loads(resp.body.decode("utf-8", errors="replace"))
            if isinstance(decoded, list):
                all_results.extend(decoded)
            elif isinstance(decoded, dict):
                all_results.append(decoded)
            else:
                raise HolosolError("Unexpected JSON-RPC batch response payload")
        return all_results


def create_web3(chain_or_uri: Union[str, int, ChainSpec] = "ethereum", **provider_kwargs: Any) -> Any:
    """Create a configured web3.Web3 instance backed by HolosolHTTPProvider (requires web3 installed)."""
    try:  # pragma: no cover
        from web3 import Web3  # type: ignore[import-not-found]
    except ImportError as exc:
        raise ImportError(
            "web3 is not installed. Install it with `pip install web3` or use HolosolHTTPProvider directly."
        ) from exc
    return Web3(HolosolHTTPProvider(chain_or_uri, **provider_kwargs))


def has_web3() -> bool:
    return _HAS_WEB3


__all__ = [
    "DEFAULT_MAX_LOG_BLOCK_RANGE",
    "MAX_RPC_BATCH_SIZE",
    "HolosolHTTPProvider",
    "create_web3",
    "has_web3",
]
