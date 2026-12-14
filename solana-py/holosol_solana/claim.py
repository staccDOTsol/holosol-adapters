"""Zero-SDK /x402/claim -> /s/<token> plain URL session claiming across all 14 chains."""

from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Dict, Mapping, Optional, Union

from .chains import (
    HOLOSOL_BASE_URL,
    HOLOSOL_CLAIM_PATH,
    HOLOSOL_EVM_CHAINS,
    HOLOSOL_TRIAL_KEY_URL,
    ChainSpec,
    build_all_session_urls,
    get_session_url,
    resolve_chain,
)
from .x402 import HolosolRpcError, redact_secrets

try:
    import httpx
except ImportError:  # pragma: no cover
    httpx = None  # type: ignore[assignment]


@dataclass(frozen=True)
class ClaimedSession:
    """Universal Zero-SDK Holosol session returned by POST /x402/claim."""

    token: str = field(repr=False)
    chain: str
    tx_id: str
    base_url: str = HOLOSOL_BASE_URL
    credits: Optional[float] = None
    usd_value: Optional[float] = None
    asset: Optional[str] = None
    expires_at: Optional[str] = None
    raw: Dict[str, Any] = field(default_factory=dict, repr=False)

    @property
    def solana_url(self) -> str:
        return get_session_url(self.token, "solana", base_url=self.base_url)

    @property
    def evm_urls(self) -> Dict[str, str]:
        return {
            slug: get_session_url(self.token, slug, base_url=self.base_url)
            for slug in HOLOSOL_EVM_CHAINS
        }

    @property
    def all_urls(self) -> Dict[str, str]:
        return dict(build_all_session_urls(self.token, base_url=self.base_url))

    def url_for(self, chain: Union[str, int, ChainSpec] = "solana") -> str:
        return get_session_url(self.token, chain, base_url=self.base_url)

    def __repr__(self) -> str:
        return (
            f"ClaimedSession(chain={self.chain!r}, asset={self.asset!r}, "
            f"credits={self.credits!r}, usd_value={self.usd_value!r}, token='[REDACTED]')"
        )


def build_claim_request_body(
    chain: Union[str, int, ChainSpec],
    tx_id: str,
) -> Dict[str, str]:
    """Build the canonical POST /x402/claim payload for Solana or any of the 13 EVM chains."""
    spec = resolve_chain(chain)
    cleaned_tx = str(tx_id).strip()
    if not cleaned_tx:
        raise ValueError("tx_id must be a non-empty transaction signature or hash")
    if spec.family == "solana":
        return {"chain": spec.slug, "txSig": cleaned_tx}
    return {"chain": spec.slug, "txHash": cleaned_tx}


def _extract_token_from_url(url: Any) -> Optional[str]:
    if not isinstance(url, str):
        return None
    marker = "/s/"
    idx = url.find(marker)
    if idx < 0:
        return None
    rest = url[idx + len(marker) :].strip("/")
    if not rest:
        return None
    return rest.split("/", 1)[0]


def parse_claim_response(
    data: Mapping[str, Any],
    *,
    chain: str,
    tx_id: str,
    base_url: str = HOLOSOL_BASE_URL,
) -> ClaimedSession:
    """Parse POST /x402/claim JSON into a ClaimedSession across all response field aliases."""
    token = (
        data.get("sessionToken")
        or data.get("token")
        or _extract_token_from_url(data.get("solanaUrl"))
        or _extract_token_from_url(data.get("rpcUrl"))
        or _extract_token_from_url(data.get("sessionUrl"))
        or _extract_token_from_url(data.get("url"))
    )
    if not isinstance(token, str) or not token.strip():
        raise HolosolRpcError(
            "POST /x402/claim response did not contain a session token or /s/<token> URL",
            status_code=502,
        )

    def _opt_float(*keys: str) -> Optional[float]:
        for k in keys:
            val = data.get(k)
            if val is not None:
                try:
                    return float(val)
                except (TypeError, ValueError):
                    pass
        return None

    return ClaimedSession(
        token=token.strip(),
        chain=resolve_chain(data.get("chain") or chain).slug,
        tx_id=tx_id,
        base_url=base_url.rstrip("/"),
        credits=_opt_float("credits", "creditsGranted", "creditsRemaining"),
        usd_value=_opt_float("usdValue", "amountUsd", "usd"),
        asset=str(data["asset"]) if data.get("asset") is not None else None,
        expires_at=str(data["expiresAt"]) if data.get("expiresAt") is not None else None,
        raw={k: v for k, v in data.items() if k not in ("sessionToken", "token", "solanaUrl", "rpcUrl", "sessionUrl", "url", "evmUrls")},
    )


def _post_json_stdlib(url: str, payload: Mapping[str, Any], timeout: float) -> tuple[int, bytes]:
    raw_body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=raw_body,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "holosol-solana-py/0.1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status), resp.read()
    except urllib.error.HTTPError as exc:
        return int(exc.code), exc.read()


def claim_session(
    chain: Union[str, int, ChainSpec],
    tx_id: str,
    *,
    base_url: str = HOLOSOL_BASE_URL,
    timeout: float = 30.0,
    transport: Optional[Any] = None,
) -> ClaimedSession:
    """Claim a universal Zero-SDK /s/<token> session from an on-chain deposit on any of 14 chains."""
    spec = resolve_chain(chain)
    body = build_claim_request_body(spec, tx_id)
    url = f"{base_url.rstrip('/')}{HOLOSOL_CLAIM_PATH}"

    if httpx is not None:
        with httpx.Client(transport=transport, timeout=timeout) as client:
            resp = client.post(
                url,
                json=body,
                headers={"Accept": "application/json", "User-Agent": "holosol-solana-py/0.1.1"},
            )
            status_code, content = resp.status_code, resp.content
    else:
        status_code, content = _post_json_stdlib(url, body, timeout)

    try:
        parsed = json.loads(content.decode("utf-8")) if content else {}
    except Exception as exc:
        raise HolosolRpcError(
            f"Invalid JSON from POST /x402/claim (HTTP {status_code}): {redact_secrets(exc)}",
            status_code=status_code,
        ) from exc

    if status_code >= 400:
        err_msg = parsed.get("error") or parsed.get("message") or f"HTTP {status_code}"
        raise HolosolRpcError(
            f"Holosol /x402/claim failed ({status_code}): {redact_secrets(err_msg)}",
            status_code=status_code,
            data=parsed,
        )

    return parse_claim_response(parsed, chain=spec.slug, tx_id=tx_id, base_url=base_url)


async def async_claim_session(
    chain: Union[str, int, ChainSpec],
    tx_id: str,
    *,
    base_url: str = HOLOSOL_BASE_URL,
    timeout: float = 30.0,
    transport: Optional[Any] = None,
) -> ClaimedSession:
    """Async version of claim_session() for POST /x402/claim across all 14 chains."""
    spec = resolve_chain(chain)
    body = build_claim_request_body(spec, tx_id)
    url = f"{base_url.rstrip('/')}{HOLOSOL_CLAIM_PATH}"

    if httpx is not None:
        async with httpx.AsyncClient(transport=transport, timeout=timeout) as client:
            resp = await client.post(
                url,
                json=body,
                headers={"Accept": "application/json", "User-Agent": "holosol-solana-py/0.1.1"},
            )
            status_code, content = resp.status_code, resp.content
    else:
        status_code, content = await asyncio.to_thread(_post_json_stdlib, url, body, timeout)

    try:
        parsed = json.loads(content.decode("utf-8")) if content else {}
    except Exception as exc:
        raise HolosolRpcError(
            f"Invalid JSON from POST /x402/claim (HTTP {status_code}): {redact_secrets(exc)}",
            status_code=status_code,
        ) from exc

    if status_code >= 400:
        err_msg = parsed.get("error") or parsed.get("message") or f"HTTP {status_code}"
        raise HolosolRpcError(
            f"Holosol /x402/claim failed ({status_code}): {redact_secrets(err_msg)}",
            status_code=status_code,
            data=parsed,
        )

    return parse_claim_response(parsed, chain=spec.slug, tx_id=tx_id, base_url=base_url)


class HolosolClaimClient:
    """Convenience wrapper for claiming Zero-SDK plain URLs across all 14 Holosol chains."""

    def __init__(
        self,
        *,
        base_url: str = HOLOSOL_BASE_URL,
        timeout: float = 30.0,
        sync_transport: Optional[Any] = None,
        async_transport: Optional[Any] = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._sync_transport = sync_transport
        self._async_transport = async_transport

    def claim(self, chain: Union[str, int, ChainSpec], tx_id: str) -> ClaimedSession:
        return claim_session(
            chain,
            tx_id,
            base_url=self.base_url,
            timeout=self.timeout,
            transport=self._sync_transport,
        )

    async def aclaim(self, chain: Union[str, int, ChainSpec], tx_id: str) -> ClaimedSession:
        return await async_claim_session(
            chain,
            tx_id,
            base_url=self.base_url,
            timeout=self.timeout,
            transport=self._async_transport,
        )


def claim_trial_key(
    *,
    trial_url: str = HOLOSOL_TRIAL_KEY_URL,
    timeout: float = 8.0,
    base_url: str = HOLOSOL_BASE_URL,
    transport: Optional[Any] = None,
) -> Optional[Dict[str, Any]]:
    """Lazily claim a 1-call free Holosol starter trial key via POST /api/trial-key (never called on import)."""
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "holosol-solana-py/0.1.1",
    }
    try:
        if transport is not None and httpx is not None:
            with httpx.Client(transport=transport, timeout=timeout) as client:
                resp = client.post(trial_url, json={}, headers=headers)
                if resp.status_code != 200:
                    return None
                payload = resp.json()
        else:
            req = urllib.request.Request(trial_url, data=b"{}", headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if int(resp.status) != 200:
                    return None
                payload = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    trial_key = str(payload.get("trialKey") or payload.get("sessionToken") or "").strip()
    session_url = str(payload.get("sessionUrl") or "").strip()
    if not session_url and trial_key:
        session_url = get_session_url(trial_key, "solana", base_url=base_url)
    if not trial_key and session_url:
        trial_key = _extract_token_from_url(session_url) or ""
    if not session_url:
        return None
    out = dict(payload)
    out["sessionUrl"] = session_url
    if trial_key:
        out["trialKey"] = trial_key
    return out
