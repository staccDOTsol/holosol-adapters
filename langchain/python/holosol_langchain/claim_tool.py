"""HolosolClaimTool: Claim Zero-SDK /s/<token> sessions via POST /x402/claim across 14 chains."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, Optional, Union

from .base import HolosolToolBase
from .chains import (
    DEFAULT_HOLOSOL_BASE_URL,
    HOLOSOL_CHAIN_SLUGS,
    build_all_session_urls,
    normalize_base_url,
    resolve_holosol_chain,
)
from .x402 import (
    DEFAULT_USER_AGENT,
    HolosolSessionStore,
    HttpTransport,
    default_http_transport,
)

_SOLANA_SIG_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,128}$")
_EVM_HASH_RE = re.compile(r"^0x[0-9a-fA-F]{64}$")


class HolosolClaimTool(HolosolToolBase):
    name = "holosol_claim_session"
    description = (
        "Claim a Zero-SDK Holosol SuperRPC plain-URL session via POST https://holosol.xyz/x402/claim "
        "from an on-chain native gas or stablecoin (USDC/USDT/USDG/NOFLOWERS) deposit across any of "
        "the 14 supported chains. Returns universal /s/<token> (Solana) and /s/<token>/evm/<chain> "
        "URLs and updates the shared HolosolSessionStore."
    )
    args_schema: Dict[str, Any] = {
        "type": "object",
        "required": ["chain"],
        "additionalProperties": False,
        "properties": {
            "chain": {
                "type": "string",
                "description": (
                    f"Chain where the deposit transaction settled ({', '.join(HOLOSOL_CHAIN_SLUGS)})."
                ),
                "enum": list(HOLOSOL_CHAIN_SLUGS),
            },
            "tx_sig": {
                "type": "string",
                "description": "Solana base58 transaction signature (alias: txSig).",
            },
            "tx_hash": {
                "type": "string",
                "description": "EVM 0x-prefixed 32-byte transaction hash (alias: txHash).",
            },
        },
    }

    def __init__(
        self,
        base_url: str = DEFAULT_HOLOSOL_BASE_URL,
        session_store: Optional[HolosolSessionStore] = None,
        http_transport: HttpTransport = default_http_transport,
        timeout: float = 30.0,
        user_agent: str = DEFAULT_USER_AGENT,
        name: Optional[str] = None,
    ) -> None:
        if name:
            self.name = name
        self.base_url = normalize_base_url(base_url)
        self.session_store = session_store
        self.http_transport = http_transport
        self.timeout = timeout
        self.user_agent = user_agent

    def _run(
        self,
        chain: Union[str, int] = "solana",
        tx_sig: Optional[str] = None,
        tx_hash: Optional[str] = None,
        txSig: Optional[str] = None,
        txHash: Optional[str] = None,
    ) -> str:
        chain_spec = resolve_holosol_chain(chain)
        tx_id = str(tx_hash or txHash or tx_sig or txSig or "").strip()
        if not tx_id:
            raise ValueError("HolosolClaimTool requires 'tx_sig' (Solana) or 'tx_hash' (EVM).")

        if chain_spec.family == "solana":
            if not _SOLANA_SIG_RE.match(tx_id):
                raise ValueError("Invalid Solana transaction signature format.")
            payload = {"chain": chain_spec.slug, "txSig": tx_id}
        else:
            if not _EVM_HASH_RE.match(tx_id):
                raise ValueError("Invalid EVM transaction hash format (expected 0x + 64 hex chars).")
            payload = {"chain": chain_spec.slug, "txHash": tx_id}

        resp = self.http_transport(
            "POST",
            f"{self.base_url}/x402/claim",
            {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": self.user_agent,
            },
            json.dumps(payload),
            self.timeout,
        )

        try:
            parsed = json.loads(resp.body)
            if not isinstance(parsed, dict):
                parsed = {"raw": parsed}
        except Exception:
            parsed = {"error": resp.body}

        if not (200 <= resp.status < 300):
            return json.dumps(
                {
                    "ok": False,
                    "status": resp.status,
                    "chain": chain_spec.slug,
                    "txId": tx_id,
                    "error": parsed.get("error") or f"HTTP {resp.status}",
                    "raw": parsed,
                }
            )

        token = parsed.get("token") or parsed.get("sessionToken")
        credits = parsed.get("credits")
        if credits is None:
            credits = parsed.get("creditsRemaining")
        usd_value = parsed.get("usdValue")
        rpc_url = parsed.get("rpcUrl")
        evm_urls = parsed.get("evmUrls")

        if isinstance(token, str) and token:
            all_urls = build_all_session_urls(token, base_url=self.base_url)
            solana_url = all_urls.pop("solana")
            rpc_url = rpc_url or solana_url
            evm_urls = evm_urls or all_urls
            if self.session_store:
                self.session_store.set_token(
                    token,
                    credits=int(credits) if isinstance(credits, (int, float)) else None,
                    usd_value=float(usd_value) if isinstance(usd_value, (int, float)) else None,
                )

        return json.dumps(
            {
                "ok": True,
                "status": resp.status,
                "chain": chain_spec.slug,
                "txId": tx_id,
                "token": token,
                "credits": credits,
                "usdValue": usd_value,
                "rpcUrl": rpc_url,
                "evmUrls": evm_urls,
                "raw": parsed,
            }
        )
