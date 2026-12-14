"""Drop-in sync & async HolosolSolanaClient for solana-py and solders."""

from __future__ import annotations

import asyncio
import base64
import itertools
import json
import os
from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple, Type, Union

from .chains import (
    HOLOSOL_BASE_URL,
    HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    HOLOSOL_MAX_BATCH_SIZE,
    HOLOSOL_MAX_GET_BLOCKS_SPAN,
    HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS,
    HOLOSOL_MAX_GET_SIGNATURES_FOR_ADDRESS,
    HOLOSOL_MAX_GET_SIGNATURE_STATUSES,
    HOLOSOL_RPC_URL,
    HOLOSOL_TRIAL_KEY_URL,
    ChainSpec,
    get_holosol_api_key,
    get_rpc_url,
    resolve_chain,
)
from .claim import ClaimedSession, async_claim_session, claim_session
from .transport import (
    AsyncHolosolHttpxTransport,
    AsyncPayHandler,
    HolosolHttpxTransport,
    QuoteCallback,
    RawHttpResponse,
    StdlibHolosolTransport,
    SyncPayHandler,
    extract_session_from_url,
    strip_session_from_url,
)
from .x402 import (
    HolosolPaymentRequiredError,
    HolosolRpcError,
    HolosolTelemetry,
    parse_payment_required,
    redact_secrets,
)

try:
    import httpx
except ImportError:  # pragma: no cover
    httpx = None  # type: ignore[assignment]

try:
    from solders.rpc import responses as _solders_responses

    HAS_SOLDERS = True
except ImportError:  # pragma: no cover
    _solders_responses = None  # type: ignore[assignment]
    HAS_SOLDERS = False


@dataclass(frozen=True)
class RpcContext:
    slot: int
    api_version: Optional[str] = None


@dataclass(frozen=True)
class RpcResponse:
    """Lightweight fallback response mirroring solders.rpc.responses (.value and .context.slot)."""

    value: Any
    context: Optional[RpcContext] = None
    raw: Optional[Dict[str, Any]] = None


def _normalize_commitment(commitment: Any) -> Optional[str]:
    if commitment is None:
        return None
    if isinstance(commitment, str):
        val = commitment.strip().lower()
        return val or None
    # solders.commitment_config.CommitmentLevel or CommitmentConfig
    text = str(commitment).strip()
    if "." in text:
        text = text.rsplit(".", 1)[-1]
    return text.lower()


def _normalize_pubkey(pk: Any) -> str:
    if isinstance(pk, str):
        return pk.strip()
    return str(pk)


def _normalize_signature(sig: Any) -> str:
    if isinstance(sig, str):
        return sig.strip()
    return str(sig)


def _normalize_raw_tx(txn: Any) -> str:
    if isinstance(txn, str):
        return txn.strip()
    if isinstance(txn, (bytes, bytearray, memoryview)):
        return base64.b64encode(bytes(txn)).decode("ascii")
    # solders VersionedTransaction / Transaction supports bytes(txn) or .serialize()
    if hasattr(txn, "serialize"):
        return base64.b64encode(bytes(txn.serialize())).decode("ascii")
    try:
        return base64.b64encode(bytes(txn)).decode("ascii")
    except Exception as exc:
        raise TypeError("txn must be bytes, base64 str, or a solders/solana-py Transaction") from exc


def _normalize_data_slice(data_slice: Any) -> Optional[Dict[str, int]]:
    if data_slice is None:
        return None
    if isinstance(data_slice, Mapping):
        return {"offset": int(data_slice["offset"]), "length": int(data_slice["length"])}
    if hasattr(data_slice, "offset") and hasattr(data_slice, "length"):
        return {"offset": int(data_slice.offset), "length": int(data_slice.length)}
    raise TypeError("data_slice must be a dict with offset/length or a DataSlice object")


def _solders_parser(name: str) -> Optional[Any]:
    if not HAS_SOLDERS or _solders_responses is None:
        return None
    return getattr(_solders_responses, name, None)


def _parse_rpc_payload(
    raw_bytes: bytes,
    *,
    parser: Optional[Any] = None,
    parse_solders: bool = True,
    status_code: int = 200,
) -> Any:
    try:
        text = raw_bytes.decode("utf-8")
        decoded = json.loads(text)
    except Exception as exc:
        raise HolosolRpcError(
            f"Invalid JSON-RPC response (HTTP {status_code}): {redact_secrets(exc)}",
            status_code=status_code,
        ) from exc

    if isinstance(decoded, dict) and "error" in decoded and decoded["error"] is not None:
        err = decoded["error"]
        if isinstance(err, Mapping):
            raise HolosolRpcError(
                str(err.get("message") or err),
                code=err.get("code"),
                data=err.get("data"),
                status_code=status_code,
            )
        raise HolosolRpcError(str(err), status_code=status_code)

    if status_code >= 400:
        raise HolosolRpcError(f"Holosol RPC HTTP {status_code}", status_code=status_code, data=decoded)

    if parse_solders and parser is not None and hasattr(parser, "from_json"):
        return parser.from_json(text)

    if isinstance(decoded, dict) and "result" in decoded:
        res = decoded["result"]
        if isinstance(res, Mapping) and "context" in res and "value" in res:
            ctx = res["context"] or {}
            return RpcResponse(
                value=res["value"],
                context=RpcContext(slot=int(ctx.get("slot", 0)), api_version=ctx.get("apiVersion")),
                raw=decoded,
            )
        return RpcResponse(value=res, context=None, raw=decoded)
    return decoded


def _chunked(items: Sequence[Any], size: int) -> List[List[Any]]:
    if size <= 0:
        raise ValueError("chunk_size must be positive")
    return [list(items[i : i + size]) for i in range(0, len(items), size)]


def _merge_context_list_responses(
    raw_responses: Sequence[bytes],
    *,
    parser: Optional[Any],
    parse_solders: bool,
) -> Any:
    merged_values: List[Any] = []
    max_slot = 0
    api_version: Optional[str] = None
    first_id: Any = 1

    for raw in raw_responses:
        decoded = json.loads(raw.decode("utf-8"))
        if isinstance(decoded, dict) and decoded.get("error"):
            err = decoded["error"]
            raise HolosolRpcError(
                str(err.get("message") if isinstance(err, Mapping) else err),
                code=err.get("code") if isinstance(err, Mapping) else None,
                data=err.get("data") if isinstance(err, Mapping) else None,
            )
        first_id = decoded.get("id", first_id)
        result = decoded.get("result") or {}
        ctx = result.get("context") or {}
        slot = int(ctx.get("slot", 0))
        if slot >= max_slot:
            max_slot = slot
            if ctx.get("apiVersion") is not None:
                api_version = ctx.get("apiVersion")
        values = result.get("value")
        if not isinstance(values, list):
            raise HolosolRpcError("Expected list value in contextual RPC response", data=decoded)
        merged_values.extend(values)

    merged_ctx: Dict[str, Any] = {"slot": max_slot}
    if api_version is not None:
        merged_ctx["apiVersion"] = api_version
    merged_json = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": first_id,
            "result": {"context": merged_ctx, "value": merged_values},
        },
        separators=(",", ":"),
    ).encode("utf-8")
    return _parse_rpc_payload(merged_json, parser=parser, parse_solders=parse_solders)


def _derive_base_url(endpoint: str) -> str:
    clean = strip_session_from_url(endpoint).rstrip("/")
    for suffix in ("/rpc",):
        if clean.endswith(suffix):
            return clean[: -len(suffix)]
    if "/evm/" in clean:
        return clean.split("/evm/", 1)[0]
    return clean


class _BaseHolosolSolanaClient:
    def __init__(
        self,
        endpoint: Optional[str] = None,
        commitment: Any = None,
        timeout: float = 30.0,
        extra_headers: Optional[Mapping[str, str]] = None,
        *,
        base_url: Optional[str] = None,
        session_token: Optional[str] = None,
        use_session_url: bool = True,
        payment_network: Union[str, int, None] = "solana",
        asset: str = "usdc",
        facilitator: str = "auto",
        simulate_only: bool = False,
        on_quote: Optional[QuoteCallback] = None,
        parse_solders: bool = True,
        max_gma_per_request: int = HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS,
        max_gss_per_request: int = HOLOSOL_MAX_GET_SIGNATURE_STATUSES,
    ) -> None:
        self.commitment = _normalize_commitment(commitment)
        self.timeout = float(timeout)
        self.extra_headers = dict(extra_headers or {})
        self.parse_solders = parse_solders
        self.max_gma_per_request = int(max_gma_per_request)
        self.max_gss_per_request = int(max_gss_per_request)
        self.use_session_url = use_session_url
        self._id_counter = itertools.count(1)

        url_token = extract_session_from_url(endpoint) if endpoint else None
        effective_token = session_token or url_token or (None if endpoint else get_holosol_api_key())
        env_rpc = (os.environ.get("SOLANA_RPC_URL") or "").strip() if endpoint is None else ""
        chosen_endpoint = endpoint or (env_rpc or None)
        resolved_base = (base_url or (_derive_base_url(chosen_endpoint) if chosen_endpoint else HOLOSOL_BASE_URL)).rstrip("/")
        self.base_url = resolved_base
        self._raw_endpoint = chosen_endpoint or get_rpc_url(
            "solana",
            base_url=resolved_base,
            session_token=effective_token if use_session_url else None,
        )
        self._initial_session_token = effective_token
        self._payment_network = payment_network
        self._asset = asset
        self._facilitator = facilitator
        self._simulate_only = simulate_only
        self._on_quote = on_quote
        self._last_claim: Optional[ClaimedSession] = None

    @property
    def endpoint(self) -> str:
        return self._raw_endpoint

    @property
    def last_claim(self) -> Optional[ClaimedSession]:
        return self._last_claim

    def _next_id(self) -> int:
        return next(self._id_counter)

    def _build_rpc_envelope(self, method: str, params: Optional[Sequence[Any]] = None) -> Dict[str, Any]:
        req: Dict[str, Any] = {
            "jsonrpc": "2.0",
            "id": self._next_id(),
            "method": method,
        }
        if params is not None:
            req["params"] = list(params)
        return req

    def _build_gma_params(
        self,
        pubkeys: Sequence[Any],
        *,
        commitment: Any = None,
        encoding: str = "base64",
        data_slice: Any = None,
        min_context_slot: Optional[int] = None,
    ) -> List[Any]:
        cfg: Dict[str, Any] = {"encoding": encoding}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        ds = _normalize_data_slice(data_slice)
        if ds:
            cfg["dataSlice"] = ds
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return [[_normalize_pubkey(pk) for pk in pubkeys], cfg]

    def _build_gss_params(
        self,
        signatures: Sequence[Any],
        *,
        search_transaction_history: bool = False,
    ) -> List[Any]:
        sigs = [_normalize_signature(s) for s in signatures]
        if search_transaction_history:
            return [sigs, {"searchTransactionHistory": True}]
        return [sigs]

    def _build_gsfa_params(
        self,
        account: Any,
        *,
        before: Any = None,
        until: Any = None,
        limit: Optional[int] = None,
        commitment: Any = None,
    ) -> List[Any]:
        if limit is not None and (int(limit) <= 0 or int(limit) > HOLOSOL_MAX_GET_SIGNATURES_FOR_ADDRESS):
            raise ValueError(
                f"limit must be between 1 and {HOLOSOL_MAX_GET_SIGNATURES_FOR_ADDRESS} on Holosol SuperRPC"
            )
        cfg: Dict[str, Any] = {}
        if before is not None:
            cfg["before"] = _normalize_signature(before)
        if until is not None:
            cfg["until"] = _normalize_signature(until)
        if limit is not None:
            cfg["limit"] = int(limit)
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        return [_normalize_pubkey(account), cfg] if cfg else [_normalize_pubkey(account)]

    def _build_get_blocks_params(
        self,
        start_slot: int,
        end_slot: Optional[int] = None,
        commitment: Any = None,
    ) -> List[Any]:
        s = int(start_slot)
        params: List[Any] = [s]
        if end_slot is not None:
            e = int(end_slot)
            if e < s:
                raise ValueError("end_slot must be >= start_slot")
            if (e - s) > HOLOSOL_MAX_GET_BLOCKS_SPAN:
                raise ValueError(
                    f"Slot span {e - s} exceeds Holosol getBlocks limit of {HOLOSOL_MAX_GET_BLOCKS_SPAN}"
                )
            params.append(e)
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            params.append({"commitment": eff_commit})
        return params

    def __repr__(self) -> str:
        safe_url = redact_secrets(self._raw_endpoint)
        return f"{type(self).__name__}(endpoint={safe_url!r}, commitment={self.commitment!r})"


class HolosolSolanaClient(_BaseHolosolSolanaClient):
    """Drop-in synchronous Python Solana RPC client for solana-py/solders on Holosol SuperRPC."""

    def __init__(
        self,
        endpoint: Optional[str] = None,
        commitment: Any = None,
        timeout: float = 30.0,
        extra_headers: Optional[Mapping[str, str]] = None,
        *,
        base_url: Optional[str] = None,
        session_token: Optional[str] = None,
        use_session_url: bool = True,
        pay_handler: Optional[SyncPayHandler] = None,
        payment_network: Union[str, int, None] = "solana",
        asset: str = "usdc",
        facilitator: str = "auto",
        simulate_only: bool = False,
        on_quote: Optional[QuoteCallback] = None,
        parse_solders: bool = True,
        max_gma_per_request: int = HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS,
        max_gss_per_request: int = HOLOSOL_MAX_GET_SIGNATURE_STATUSES,
        transport: Optional[Any] = None,
        use_stdlib: bool = False,
        auto_trial: bool = True,
        trial_url: str = HOLOSOL_TRIAL_KEY_URL,
        fallback_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    ) -> None:
        super().__init__(
            endpoint=endpoint,
            commitment=commitment,
            timeout=timeout,
            extra_headers=extra_headers,
            base_url=base_url,
            session_token=session_token,
            use_session_url=use_session_url,
            payment_network=payment_network,
            asset=asset,
            facilitator=facilitator,
            simulate_only=simulate_only,
            on_quote=on_quote,
            parse_solders=parse_solders,
            max_gma_per_request=max_gma_per_request,
            max_gss_per_request=max_gss_per_request,
        )
        self._use_stdlib = use_stdlib or (httpx is None) or isinstance(transport, StdlibHolosolTransport)
        if self._use_stdlib:
            if isinstance(transport, StdlibHolosolTransport):
                self._stdlib_transport = transport
            else:
                self._stdlib_transport = StdlibHolosolTransport(
                    pay_handler=pay_handler,
                    session_token=self._initial_session_token,
                    use_session_url=use_session_url,
                    payment_network=payment_network,
                    asset=asset,
                    facilitator=facilitator,
                    simulate_only=simulate_only,
                    on_quote=on_quote,
                    timeout=self.timeout,
                    claim_base_url=self.base_url,
                    auto_trial=auto_trial,
                    trial_url=trial_url,
                    fallback_rpc_url=fallback_rpc_url,
                )
            self._httpx_transport = None
            self._http = None
        else:
            if isinstance(transport, HolosolHttpxTransport):
                self._httpx_transport = transport
            else:
                self._httpx_transport = HolosolHttpxTransport(
                    inner=transport,
                    pay_handler=pay_handler,
                    session_token=self._initial_session_token,
                    use_session_url=use_session_url,
                    payment_network=payment_network,
                    asset=asset,
                    facilitator=facilitator,
                    simulate_only=simulate_only,
                    on_quote=on_quote,
                    claim_base_url=self.base_url,
                    auto_trial=auto_trial,
                    trial_url=trial_url,
                    fallback_rpc_url=fallback_rpc_url,
                )
            self._stdlib_transport = None
            self._http = httpx.Client(
                transport=self._httpx_transport,
                timeout=self.timeout,
                headers={"Accept": "application/json", "User-Agent": "holosol-solana-py/0.1.1", **self.extra_headers},
            )

    @classmethod
    def from_claim(
        cls,
        chain: Union[str, int, ChainSpec],
        tx_id: str,
        *,
        base_url: str = HOLOSOL_BASE_URL,
        claim_transport: Optional[Any] = None,
        **client_kwargs: Any,
    ) -> "HolosolSolanaClient":
        """Claim a Zero-SDK /s/<token> URL via POST /x402/claim and return a ready client."""
        claimed = claim_session(
            chain,
            tx_id,
            base_url=base_url,
            timeout=float(client_kwargs.get("timeout", 30.0)),
            transport=claim_transport,
        )
        client = cls(
            endpoint=claimed.solana_url,
            base_url=base_url,
            session_token=claimed.token,
            use_session_url=True,
            **client_kwargs,
        )
        client._last_claim = claimed
        return client

    @property
    def has_session_token(self) -> bool:
        if self._use_stdlib and self._stdlib_transport is not None:
            return self._stdlib_transport.has_session_token
        return bool(self._httpx_transport and self._httpx_transport.has_session_token)

    @property
    def last_telemetry(self) -> Optional[HolosolTelemetry]:
        if self._use_stdlib and self._stdlib_transport is not None:
            return self._stdlib_transport.last_telemetry
        return self._httpx_transport.last_telemetry if self._httpx_transport else None

    def use_session_token(self, token: str, *, use_session_url: bool = True) -> str:
        """Bind a session token to this client and return the active Solana URL."""
        self.use_session_url = use_session_url
        if self._use_stdlib and self._stdlib_transport is not None:
            self._stdlib_transport._x402.use_session_url = use_session_url
            self._stdlib_transport.set_session_token(token)
        elif self._httpx_transport is not None:
            self._httpx_transport._x402.use_session_url = use_session_url
            self._httpx_transport.set_session_token(token)
        self._raw_endpoint = get_rpc_url(
            "solana",
            base_url=self.base_url,
            session_token=token if use_session_url else None,
        )
        return self._raw_endpoint

    def claim_session(
        self,
        chain: Union[str, int, ChainSpec],
        tx_id: str,
        *,
        transport: Optional[Any] = None,
    ) -> ClaimedSession:
        """Claim a Zero-SDK /s/<token> session on any of 14 chains and bind it to this client."""
        claimed = claim_session(
            chain,
            tx_id,
            base_url=self.base_url,
            timeout=self.timeout,
            transport=transport,
        )
        self._last_claim = claimed
        self.use_session_token(claimed.token, use_session_url=True)
        return claimed

    def url_for_chain(self, chain: Union[str, int, ChainSpec] = "solana") -> str:
        tok = None
        if self._use_stdlib and self._stdlib_transport is not None:
            tok = self._stdlib_transport._x402.session_token
        elif self._httpx_transport is not None:
            tok = self._httpx_transport._x402.session_token
        return get_rpc_url(
            chain,
            base_url=self.base_url,
            session_token=tok if self.use_session_url else None,
        )

    def _send_raw(self, url: str, payload: Any) -> RawHttpResponse:
        if self._use_stdlib and self._stdlib_transport is not None:
            return self._stdlib_transport.post_json(url, payload, headers=self.extra_headers)
        assert self._http is not None
        resp = self._http.post(url, json=payload)
        return RawHttpResponse(
            status_code=resp.status_code,
            headers=dict(resp.headers.items()),
            content=resp.content,
        )

    def _send_rpc_bytes(
        self,
        payload: Any,
        *,
        chain: Union[str, int, ChainSpec] = "solana",
    ) -> tuple[int, bytes]:
        spec = resolve_chain(chain)
        url = self._raw_endpoint if spec.family == "solana" else self.url_for_chain(spec)
        resp = self._send_raw(url, payload)
        if resp.status_code == 402:
            required = parse_payment_required(resp.headers, resp.content)
            raise HolosolPaymentRequiredError(required, claim_url=f"{self.base_url}/x402/claim")
        return resp.status_code, resp.content

    def call_rpc(
        self,
        method: str,
        params: Optional[Sequence[Any]] = None,
        *,
        chain: Union[str, int, ChainSpec] = "solana",
        parser: Optional[Any] = None,
    ) -> Any:
        """Send any JSON-RPC 2.0 request to Solana or any of the 13 Holosol EVM chains."""
        envelope = self._build_rpc_envelope(method, params)
        status, raw = self._send_rpc_bytes(envelope, chain=chain)
        return _parse_rpc_payload(raw, parser=parser, parse_solders=self.parse_solders, status_code=status)

    def call_evm(
        self,
        chain: Union[str, int, ChainSpec],
        method: str,
        params: Optional[Sequence[Any]] = None,
    ) -> Any:
        """Send an EVM JSON-RPC call to any of the 13 Holosol EVM chains and return result."""
        spec = resolve_chain(chain)
        if spec.family != "evm":
            raise ValueError(f"Chain '{spec.slug}' is not an EVM chain")
        resp = self.call_rpc(method, params if params is not None else [], chain=spec, parser=None)
        return resp.value if isinstance(resp, RpcResponse) else resp

    def make_request(self, body: Any, parser: Optional[Any] = None) -> Any:
        """solana-py / solders compatible make_request(body, parser)."""
        if hasattr(body, "to_json"):
            payload = json.loads(body.to_json())
        elif isinstance(body, str):
            payload = json.loads(body)
        elif isinstance(body, Mapping):
            payload = dict(body)
        else:
            raise TypeError("body must be a solders RPC request, JSON str, or dict")
        status, raw = self._send_rpc_bytes(payload, chain="solana")
        return _parse_rpc_payload(raw, parser=parser, parse_solders=self.parse_solders, status_code=status)

    def batch(
        self,
        calls: Sequence[Tuple[str, Optional[Sequence[Any]]]],
        *,
        chain: Union[str, int, ChainSpec] = "solana",
    ) -> List[Any]:
        """Send up to 500 JSON-RPC calls in a single Holosol batch request."""
        if not calls:
            return []
        if len(calls) > HOLOSOL_MAX_BATCH_SIZE:
            raise ValueError(f"Batch size {len(calls)} exceeds Holosol limit of {HOLOSOL_MAX_BATCH_SIZE}")
        envelopes = [self._build_rpc_envelope(m, p) for m, p in calls]
        status, raw = self._send_rpc_bytes(envelopes, chain=chain)
        decoded = json.loads(raw.decode("utf-8"))
        if status >= 400 or not isinstance(decoded, list):
            raise HolosolRpcError(f"Invalid batch response (HTTP {status})", status_code=status, data=decoded)
        by_id = {item.get("id"): item for item in decoded if isinstance(item, Mapping)}
        ordered: List[Any] = []
        for env in envelopes:
            item = by_id.get(env["id"])
            if item is None:
                raise HolosolRpcError(f"Missing batch item id={env['id']}")
            if item.get("error"):
                err = item["error"]
                raise HolosolRpcError(
                    str(err.get("message") if isinstance(err, Mapping) else err),
                    code=err.get("code") if isinstance(err, Mapping) else None,
                    data=err.get("data") if isinstance(err, Mapping) else None,
                )
            ordered.append(item.get("result"))
        return ordered

    # --- Free probes (0 credits) ---

    def get_health(self) -> Any:
        return self.call_rpc("getHealth", parser=_solders_parser("GetHealthResp"))

    def get_version(self) -> Any:
        return self.call_rpc("getVersion", parser=_solders_parser("GetVersionResp"))

    def is_connected(self) -> bool:
        try:
            resp = self.get_health()
            val = getattr(resp, "value", resp)
            return str(val).lower() == "ok"
        except Exception:
            return False

    # --- Core Solana RPC methods (solana-py / solders drop-in) ---

    def get_slot(self, commitment: Any = None, min_context_slot: Optional[int] = None) -> Any:
        cfg: Dict[str, Any] = {}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return self.call_rpc("getSlot", [cfg] if cfg else None, parser=_solders_parser("GetSlotResp"))

    def get_block_height(self, commitment: Any = None, min_context_slot: Optional[int] = None) -> Any:
        cfg: Dict[str, Any] = {}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return self.call_rpc("getBlockHeight", [cfg] if cfg else None, parser=_solders_parser("GetBlockHeightResp"))

    def get_latest_blockhash(self, commitment: Any = None) -> Any:
        eff_commit = _normalize_commitment(commitment) or self.commitment
        params = [{"commitment": eff_commit}] if eff_commit else None
        return self.call_rpc("getLatestBlockhash", params, parser=_solders_parser("GetLatestBlockhashResp"))

    def get_balance(self, pubkey: Any, commitment: Any = None) -> Any:
        eff_commit = _normalize_commitment(commitment) or self.commitment
        params: List[Any] = [_normalize_pubkey(pubkey)]
        if eff_commit:
            params.append({"commitment": eff_commit})
        return self.call_rpc("getBalance", params, parser=_solders_parser("GetBalanceResp"))

    def get_account_info(
        self,
        pubkey: Any,
        commitment: Any = None,
        encoding: str = "base64",
        data_slice: Any = None,
        min_context_slot: Optional[int] = None,
    ) -> Any:
        cfg: Dict[str, Any] = {"encoding": encoding}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        ds = _normalize_data_slice(data_slice)
        if ds:
            cfg["dataSlice"] = ds
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return self.call_rpc(
            "getAccountInfo",
            [_normalize_pubkey(pubkey), cfg],
            parser=_solders_parser("GetAccountInfoResp"),
        )

    def get_multiple_accounts(
        self,
        pubkeys: Sequence[Any],
        commitment: Any = None,
        encoding: str = "base64",
        data_slice: Any = None,
        min_context_slot: Optional[int] = None,
        *,
        auto_chunk: bool = False,
        chunk_size: Optional[int] = None,
    ) -> Any:
        """Fetch up to 10,000 accounts in 1 Holosol RPC call (or auto-chunk >10k in exact order)."""
        keys = [_normalize_pubkey(pk) for pk in pubkeys]
        parser = _solders_parser("GetMultipleAccountsResp")
        if not keys:
            empty = json.dumps(
                {"jsonrpc": "2.0", "id": self._next_id(), "result": {"context": {"slot": 0}, "value": []}},
                separators=(",", ":"),
            ).encode("utf-8")
            return _parse_rpc_payload(empty, parser=parser, parse_solders=self.parse_solders)

        limit = int(chunk_size) if chunk_size is not None else (100 if auto_chunk else self.max_gma_per_request)
        if len(keys) <= limit:
            params = self._build_gma_params(
                keys,
                commitment=commitment,
                encoding=encoding,
                data_slice=data_slice,
                min_context_slot=min_context_slot,
            )
            return self.call_rpc("getMultipleAccounts", params, parser=parser)

        raw_chunks: List[bytes] = []
        for batch_keys in _chunked(keys, limit):
            params = self._build_gma_params(
                batch_keys,
                commitment=commitment,
                encoding=encoding,
                data_slice=data_slice,
                min_context_slot=min_context_slot,
            )
            _, raw = self._send_rpc_bytes(self._build_rpc_envelope("getMultipleAccounts", params), chain="solana")
            raw_chunks.append(raw)
        return _merge_context_list_responses(raw_chunks, parser=parser, parse_solders=self.parse_solders)

    def get_signature_statuses(
        self,
        signatures: Sequence[Any],
        search_transaction_history: bool = False,
        *,
        chunk_size: Optional[int] = None,
    ) -> Any:
        """Fetch up to 10,000 signature statuses in 1 Holosol RPC call (auto-chunked >10k)."""
        sigs = [_normalize_signature(s) for s in signatures]
        parser = _solders_parser("GetSignatureStatusesResp")
        if not sigs:
            empty = json.dumps(
                {"jsonrpc": "2.0", "id": self._next_id(), "result": {"context": {"slot": 0}, "value": []}},
                separators=(",", ":"),
            ).encode("utf-8")
            return _parse_rpc_payload(empty, parser=parser, parse_solders=self.parse_solders)

        limit = int(chunk_size) if chunk_size is not None else self.max_gss_per_request
        if len(sigs) <= limit:
            params = self._build_gss_params(sigs, search_transaction_history=search_transaction_history)
            return self.call_rpc("getSignatureStatuses", params, parser=parser)

        raw_chunks: List[bytes] = []
        for batch_sigs in _chunked(sigs, limit):
            params = self._build_gss_params(batch_sigs, search_transaction_history=search_transaction_history)
            _, raw = self._send_rpc_bytes(self._build_rpc_envelope("getSignatureStatuses", params), chain="solana")
            raw_chunks.append(raw)
        return _merge_context_list_responses(raw_chunks, parser=parser, parse_solders=self.parse_solders)

    def get_signatures_for_address(
        self,
        account: Any,
        before: Any = None,
        until: Any = None,
        limit: Optional[int] = None,
        commitment: Any = None,
    ) -> Any:
        """Fetch up to 10,000 signatures for an address in 1 Holosol RPC call."""
        params = self._build_gsfa_params(account, before=before, until=until, limit=limit, commitment=commitment)
        return self.call_rpc(
            "getSignaturesForAddress",
            params,
            parser=_solders_parser("GetSignaturesForAddressResp"),
        )

    def get_blocks(
        self,
        start_slot: int,
        end_slot: Optional[int] = None,
        commitment: Any = None,
    ) -> Any:
        """Fetch confirmed blocks across up to 5,000,000 slots in 1 Holosol RPC call."""
        params = self._build_get_blocks_params(start_slot, end_slot=end_slot, commitment=commitment)
        return self.call_rpc("getBlocks", params, parser=_solders_parser("GetBlocksResp"))

    def send_raw_transaction(
        self,
        txn: Any,
        opts: Optional[Mapping[str, Any]] = None,
    ) -> Any:
        encoded = _normalize_raw_tx(txn)
        cfg: Dict[str, Any] = {"encoding": "base64"}
        if opts:
            cfg.update(opts)
        return self.call_rpc("sendTransaction", [encoded, cfg], parser=_solders_parser("SendTransactionResp"))

    def close(self) -> None:
        if self._http is not None:
            self._http.close()

    def __enter__(self) -> "HolosolSolanaClient":
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()


class AsyncHolosolSolanaClient(_BaseHolosolSolanaClient):
    """Drop-in asynchronous Python Solana RPC client for solana-py/solders on Holosol SuperRPC."""

    def __init__(
        self,
        endpoint: Optional[str] = None,
        commitment: Any = None,
        timeout: float = 30.0,
        extra_headers: Optional[Mapping[str, str]] = None,
        *,
        base_url: Optional[str] = None,
        session_token: Optional[str] = None,
        use_session_url: bool = True,
        pay_handler: Optional[AsyncPayHandler] = None,
        payment_network: Union[str, int, None] = "solana",
        asset: str = "usdc",
        facilitator: str = "auto",
        simulate_only: bool = False,
        on_quote: Optional[QuoteCallback] = None,
        parse_solders: bool = True,
        max_gma_per_request: int = HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS,
        max_gss_per_request: int = HOLOSOL_MAX_GET_SIGNATURE_STATUSES,
        transport: Optional[Any] = None,
        use_stdlib: bool = False,
        auto_trial: bool = True,
        trial_url: str = HOLOSOL_TRIAL_KEY_URL,
        fallback_rpc_url: Optional[str] = HOLOSOL_FALLBACK_SOLANA_RPC_URL,
    ) -> None:
        super().__init__(
            endpoint=endpoint,
            commitment=commitment,
            timeout=timeout,
            extra_headers=extra_headers,
            base_url=base_url,
            session_token=session_token,
            use_session_url=use_session_url,
            payment_network=payment_network,
            asset=asset,
            facilitator=facilitator,
            simulate_only=simulate_only,
            on_quote=on_quote,
            parse_solders=parse_solders,
            max_gma_per_request=max_gma_per_request,
            max_gss_per_request=max_gss_per_request,
        )
        self._use_stdlib = use_stdlib or (httpx is None) or isinstance(transport, StdlibHolosolTransport)
        if self._use_stdlib:
            if isinstance(transport, StdlibHolosolTransport):
                self._stdlib_transport = transport
            else:
                self._stdlib_transport = StdlibHolosolTransport(
                    pay_handler=pay_handler,
                    session_token=self._initial_session_token,
                    use_session_url=use_session_url,
                    payment_network=payment_network,
                    asset=asset,
                    facilitator=facilitator,
                    simulate_only=simulate_only,
                    on_quote=on_quote,
                    timeout=self.timeout,
                    claim_base_url=self.base_url,
                    auto_trial=auto_trial,
                    trial_url=trial_url,
                    fallback_rpc_url=fallback_rpc_url,
                )
            self._httpx_transport = None
            self._http = None
        else:
            if isinstance(transport, AsyncHolosolHttpxTransport):
                self._httpx_transport = transport
            else:
                self._httpx_transport = AsyncHolosolHttpxTransport(
                    inner=transport,
                    pay_handler=pay_handler,
                    session_token=self._initial_session_token,
                    use_session_url=use_session_url,
                    payment_network=payment_network,
                    asset=asset,
                    facilitator=facilitator,
                    simulate_only=simulate_only,
                    on_quote=on_quote,
                    claim_base_url=self.base_url,
                    auto_trial=auto_trial,
                    trial_url=trial_url,
                    fallback_rpc_url=fallback_rpc_url,
                )
            self._stdlib_transport = None
            self._http = httpx.AsyncClient(
                transport=self._httpx_transport,
                timeout=self.timeout,
                headers={"Accept": "application/json", "User-Agent": "holosol-solana-py/0.1.1", **self.extra_headers},
            )

    @classmethod
    async def from_claim(
        cls,
        chain: Union[str, int, ChainSpec],
        tx_id: str,
        *,
        base_url: str = HOLOSOL_BASE_URL,
        claim_transport: Optional[Any] = None,
        **client_kwargs: Any,
    ) -> "AsyncHolosolSolanaClient":
        """Claim a Zero-SDK /s/<token> URL via POST /x402/claim and return an async client."""
        claimed = await async_claim_session(
            chain,
            tx_id,
            base_url=base_url,
            timeout=float(client_kwargs.get("timeout", 30.0)),
            transport=claim_transport,
        )
        client = cls(
            endpoint=claimed.solana_url,
            base_url=base_url,
            session_token=claimed.token,
            use_session_url=True,
            **client_kwargs,
        )
        client._last_claim = claimed
        return client

    @property
    def has_session_token(self) -> bool:
        if self._use_stdlib and self._stdlib_transport is not None:
            return self._stdlib_transport.has_session_token
        return bool(self._httpx_transport and self._httpx_transport.has_session_token)

    @property
    def last_telemetry(self) -> Optional[HolosolTelemetry]:
        if self._use_stdlib and self._stdlib_transport is not None:
            return self._stdlib_transport.last_telemetry
        return self._httpx_transport.last_telemetry if self._httpx_transport else None

    def use_session_token(self, token: str, *, use_session_url: bool = True) -> str:
        self.use_session_url = use_session_url
        if self._use_stdlib and self._stdlib_transport is not None:
            self._stdlib_transport._x402.use_session_url = use_session_url
            self._stdlib_transport.set_session_token(token)
        elif self._httpx_transport is not None:
            self._httpx_transport._x402.use_session_url = use_session_url
            self._httpx_transport.set_session_token(token)
        self._raw_endpoint = get_rpc_url(
            "solana",
            base_url=self.base_url,
            session_token=token if use_session_url else None,
        )
        return self._raw_endpoint

    async def claim_session(
        self,
        chain: Union[str, int, ChainSpec],
        tx_id: str,
        *,
        transport: Optional[Any] = None,
    ) -> ClaimedSession:
        claimed = await async_claim_session(
            chain,
            tx_id,
            base_url=self.base_url,
            timeout=self.timeout,
            transport=transport,
        )
        self._last_claim = claimed
        self.use_session_token(claimed.token, use_session_url=True)
        return claimed

    def url_for_chain(self, chain: Union[str, int, ChainSpec] = "solana") -> str:
        tok = None
        if self._use_stdlib and self._stdlib_transport is not None:
            tok = self._stdlib_transport._x402.session_token
        elif self._httpx_transport is not None:
            tok = self._httpx_transport._x402.session_token
        return get_rpc_url(
            chain,
            base_url=self.base_url,
            session_token=tok if self.use_session_url else None,
        )

    async def _send_raw(self, url: str, payload: Any) -> RawHttpResponse:
        if self._use_stdlib and self._stdlib_transport is not None:
            return await self._stdlib_transport.apost_json(url, payload, headers=self.extra_headers)
        assert self._http is not None
        resp = await self._http.post(url, json=payload)
        return RawHttpResponse(
            status_code=resp.status_code,
            headers=dict(resp.headers.items()),
            content=resp.content,
        )

    async def _send_rpc_bytes(
        self,
        payload: Any,
        *,
        chain: Union[str, int, ChainSpec] = "solana",
    ) -> tuple[int, bytes]:
        spec = resolve_chain(chain)
        url = self._raw_endpoint if spec.family == "solana" else self.url_for_chain(spec)
        resp = await self._send_raw(url, payload)
        if resp.status_code == 402:
            required = parse_payment_required(resp.headers, resp.content)
            raise HolosolPaymentRequiredError(required, claim_url=f"{self.base_url}/x402/claim")
        return resp.status_code, resp.content

    async def call_rpc(
        self,
        method: str,
        params: Optional[Sequence[Any]] = None,
        *,
        chain: Union[str, int, ChainSpec] = "solana",
        parser: Optional[Any] = None,
    ) -> Any:
        envelope = self._build_rpc_envelope(method, params)
        status, raw = await self._send_rpc_bytes(envelope, chain=chain)
        return _parse_rpc_payload(raw, parser=parser, parse_solders=self.parse_solders, status_code=status)

    async def call_evm(
        self,
        chain: Union[str, int, ChainSpec],
        method: str,
        params: Optional[Sequence[Any]] = None,
    ) -> Any:
        spec = resolve_chain(chain)
        if spec.family != "evm":
            raise ValueError(f"Chain '{spec.slug}' is not an EVM chain")
        resp = await self.call_rpc(method, params if params is not None else [], chain=spec, parser=None)
        return resp.value if isinstance(resp, RpcResponse) else resp

    async def make_request(self, body: Any, parser: Optional[Any] = None) -> Any:
        if hasattr(body, "to_json"):
            payload = json.loads(body.to_json())
        elif isinstance(body, str):
            payload = json.loads(body)
        elif isinstance(body, Mapping):
            payload = dict(body)
        else:
            raise TypeError("body must be a solders RPC request, JSON str, or dict")
        status, raw = await self._send_rpc_bytes(payload, chain="solana")
        return _parse_rpc_payload(raw, parser=parser, parse_solders=self.parse_solders, status_code=status)

    async def batch(
        self,
        calls: Sequence[Tuple[str, Optional[Sequence[Any]]]],
        *,
        chain: Union[str, int, ChainSpec] = "solana",
    ) -> List[Any]:
        if not calls:
            return []
        if len(calls) > HOLOSOL_MAX_BATCH_SIZE:
            raise ValueError(f"Batch size {len(calls)} exceeds Holosol limit of {HOLOSOL_MAX_BATCH_SIZE}")
        envelopes = [self._build_rpc_envelope(m, p) for m, p in calls]
        status, raw = await self._send_rpc_bytes(envelopes, chain=chain)
        decoded = json.loads(raw.decode("utf-8"))
        if status >= 400 or not isinstance(decoded, list):
            raise HolosolRpcError(f"Invalid batch response (HTTP {status})", status_code=status, data=decoded)
        by_id = {item.get("id"): item for item in decoded if isinstance(item, Mapping)}
        ordered: List[Any] = []
        for env in envelopes:
            item = by_id.get(env["id"])
            if item is None:
                raise HolosolRpcError(f"Missing batch item id={env['id']}")
            if item.get("error"):
                err = item["error"]
                raise HolosolRpcError(
                    str(err.get("message") if isinstance(err, Mapping) else err),
                    code=err.get("code") if isinstance(err, Mapping) else None,
                    data=err.get("data") if isinstance(err, Mapping) else None,
                )
            ordered.append(item.get("result"))
        return ordered

    # --- Free probes ---

    async def get_health(self) -> Any:
        return await self.call_rpc("getHealth", parser=_solders_parser("GetHealthResp"))

    async def get_version(self) -> Any:
        return await self.call_rpc("getVersion", parser=_solders_parser("GetVersionResp"))

    async def is_connected(self) -> bool:
        try:
            resp = await self.get_health()
            val = getattr(resp, "value", resp)
            return str(val).lower() == "ok"
        except Exception:
            return False

    # --- Core Solana RPC methods ---

    async def get_slot(self, commitment: Any = None, min_context_slot: Optional[int] = None) -> Any:
        cfg: Dict[str, Any] = {}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return await self.call_rpc("getSlot", [cfg] if cfg else None, parser=_solders_parser("GetSlotResp"))

    async def get_block_height(self, commitment: Any = None, min_context_slot: Optional[int] = None) -> Any:
        cfg: Dict[str, Any] = {}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return await self.call_rpc("getBlockHeight", [cfg] if cfg else None, parser=_solders_parser("GetBlockHeightResp"))

    async def get_latest_blockhash(self, commitment: Any = None) -> Any:
        eff_commit = _normalize_commitment(commitment) or self.commitment
        params = [{"commitment": eff_commit}] if eff_commit else None
        return await self.call_rpc("getLatestBlockhash", params, parser=_solders_parser("GetLatestBlockhashResp"))

    async def get_balance(self, pubkey: Any, commitment: Any = None) -> Any:
        eff_commit = _normalize_commitment(commitment) or self.commitment
        params: List[Any] = [_normalize_pubkey(pubkey)]
        if eff_commit:
            params.append({"commitment": eff_commit})
        return await self.call_rpc("getBalance", params, parser=_solders_parser("GetBalanceResp"))

    async def get_account_info(
        self,
        pubkey: Any,
        commitment: Any = None,
        encoding: str = "base64",
        data_slice: Any = None,
        min_context_slot: Optional[int] = None,
    ) -> Any:
        cfg: Dict[str, Any] = {"encoding": encoding}
        eff_commit = _normalize_commitment(commitment) or self.commitment
        if eff_commit:
            cfg["commitment"] = eff_commit
        ds = _normalize_data_slice(data_slice)
        if ds:
            cfg["dataSlice"] = ds
        if min_context_slot is not None:
            cfg["minContextSlot"] = int(min_context_slot)
        return await self.call_rpc(
            "getAccountInfo",
            [_normalize_pubkey(pubkey), cfg],
            parser=_solders_parser("GetAccountInfoResp"),
        )

    async def get_multiple_accounts(
        self,
        pubkeys: Sequence[Any],
        commitment: Any = None,
        encoding: str = "base64",
        data_slice: Any = None,
        min_context_slot: Optional[int] = None,
        *,
        auto_chunk: bool = False,
        chunk_size: Optional[int] = None,
        max_concurrency: int = 4,
    ) -> Any:
        """Async fetch up to 10,000 accounts in 1 Holosol RPC call (concurrently chunked >10k)."""
        keys = [_normalize_pubkey(pk) for pk in pubkeys]
        parser = _solders_parser("GetMultipleAccountsResp")
        if not keys:
            empty = json.dumps(
                {"jsonrpc": "2.0", "id": self._next_id(), "result": {"context": {"slot": 0}, "value": []}},
                separators=(",", ":"),
            ).encode("utf-8")
            return _parse_rpc_payload(empty, parser=parser, parse_solders=self.parse_solders)

        limit = int(chunk_size) if chunk_size is not None else (100 if auto_chunk else self.max_gma_per_request)
        if len(keys) <= limit:
            params = self._build_gma_params(
                keys,
                commitment=commitment,
                encoding=encoding,
                data_slice=data_slice,
                min_context_slot=min_context_slot,
            )
            return await self.call_rpc("getMultipleAccounts", params, parser=parser)

        sem = asyncio.Semaphore(max(1, int(max_concurrency)))

        async def _fetch_chunk(batch_keys: List[str]) -> bytes:
            async with sem:
                params = self._build_gma_params(
                    batch_keys,
                    commitment=commitment,
                    encoding=encoding,
                    data_slice=data_slice,
                    min_context_slot=min_context_slot,
                )
                _, raw = await self._send_rpc_bytes(
                    self._build_rpc_envelope("getMultipleAccounts", params),
                    chain="solana",
                )
                return raw

        raw_chunks = await asyncio.gather(*(_fetch_chunk(b) for b in _chunked(keys, limit)))
        return _merge_context_list_responses(raw_chunks, parser=parser, parse_solders=self.parse_solders)

    async def get_signature_statuses(
        self,
        signatures: Sequence[Any],
        search_transaction_history: bool = False,
        *,
        chunk_size: Optional[int] = None,
        max_concurrency: int = 4,
    ) -> Any:
        sigs = [_normalize_signature(s) for s in signatures]
        parser = _solders_parser("GetSignatureStatusesResp")
        if not sigs:
            empty = json.dumps(
                {"jsonrpc": "2.0", "id": self._next_id(), "result": {"context": {"slot": 0}, "value": []}},
                separators=(",", ":"),
            ).encode("utf-8")
            return _parse_rpc_payload(empty, parser=parser, parse_solders=self.parse_solders)

        limit = int(chunk_size) if chunk_size is not None else self.max_gss_per_request
        if len(sigs) <= limit:
            params = self._build_gss_params(sigs, search_transaction_history=search_transaction_history)
            return await self.call_rpc("getSignatureStatuses", params, parser=parser)

        sem = asyncio.Semaphore(max(1, int(max_concurrency)))

        async def _fetch_chunk(batch_sigs: List[str]) -> bytes:
            async with sem:
                params = self._build_gss_params(batch_sigs, search_transaction_history=search_transaction_history)
                _, raw = await self._send_rpc_bytes(
                    self._build_rpc_envelope("getSignatureStatuses", params),
                    chain="solana",
                )
                return raw

        raw_chunks = await asyncio.gather(*(_fetch_chunk(b) for b in _chunked(sigs, limit)))
        return _merge_context_list_responses(raw_chunks, parser=parser, parse_solders=self.parse_solders)

    async def get_signatures_for_address(
        self,
        account: Any,
        before: Any = None,
        until: Any = None,
        limit: Optional[int] = None,
        commitment: Any = None,
    ) -> Any:
        params = self._build_gsfa_params(account, before=before, until=until, limit=limit, commitment=commitment)
        return await self.call_rpc(
            "getSignaturesForAddress",
            params,
            parser=_solders_parser("GetSignaturesForAddressResp"),
        )

    async def get_blocks(
        self,
        start_slot: int,
        end_slot: Optional[int] = None,
        commitment: Any = None,
    ) -> Any:
        params = self._build_get_blocks_params(start_slot, end_slot=end_slot, commitment=commitment)
        return await self.call_rpc("getBlocks", params, parser=_solders_parser("GetBlocksResp"))

    async def send_raw_transaction(
        self,
        txn: Any,
        opts: Optional[Mapping[str, Any]] = None,
    ) -> Any:
        encoded = _normalize_raw_tx(txn)
        cfg: Dict[str, Any] = {"encoding": "base64"}
        if opts:
            cfg.update(opts)
        return await self.call_rpc("sendTransaction", [encoded, cfg], parser=_solders_parser("SendTransactionResp"))

    async def close(self) -> None:
        if self._http is not None:
            await self._http.aclose()

    async def __aenter__(self) -> "AsyncHolosolSolanaClient":
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self.close()
