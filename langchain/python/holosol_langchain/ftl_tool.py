"""FtlFeedTool: Query FTL (https://ftl.holosol.xyz) 37-DEX Solana LP firehose and lp-zap Composer."""

from __future__ import annotations

import json
import re
import urllib.parse
from typing import Any, Dict, Optional, Tuple, Union

from .base import HolosolToolBase
from .chains import DEFAULT_FTL_BASE_URL, normalize_base_url
from .x402 import DEFAULT_USER_AGENT, HttpTransport, default_http_transport

_PUBKEY_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,48}$")
_VENUE_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$", re.IGNORECASE)

FTL_ACTIONS: Tuple[str, ...] = (
    "feed",
    "hot",
    "venues",
    "leaderboard",
    "status",
    "programs",
    "composer_health",
    "composer_learn",
    "composer_intent",
    "composer_yolo",
    "quote",
    "zap_plan",
)


class FtlFeedTool(HolosolToolBase):
    name = "ftl_feed"
    description = (
        "Query FTL (https://ftl.holosol.xyz), the live 37-DEX Solana LP firehose and mainnet "
        "lp-zap v4 atomic Composer (ETZVHjJs...). Supports live LP feed, hot tokens, 37 indexed "
        "DEX venues, wallet leaderboard, program researcher, swap quotes, and zap plans."
    )
    args_schema: Dict[str, Any] = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "action": {
                "type": "string",
                "description": (
                    "FTL action to execute (default: feed). Options: "
                    + ", ".join(FTL_ACTIONS)
                ),
                "enum": list(FTL_ACTIONS),
            },
            "limit": {
                "type": "integer",
                "description": "Max number of feed or hot token rows (1-200).",
            },
            "venue": {
                "type": "string",
                "description": "Optional Solana DEX venue slug filter (e.g. meteora-dlmm, pumpfun).",
            },
            "chain": {
                "type": "string",
                "description": "Chain parameter for feed/leaderboard (default: solana).",
            },
            "program": {
                "type": "string",
                "description": "Base58 Solana program pubkey required for composer_learn.",
            },
            "filter": {
                "type": "string",
                "description": "Optional filter for programs action (e.g. known).",
            },
            "input_mint": {
                "type": "string",
                "description": "Input SPL mint address for quote action (alias: inputMint).",
            },
            "output_mint": {
                "type": "string",
                "description": "Output SPL mint address for quote action (alias: outputMint).",
            },
            "amount": {
                "type": "string",
                "description": "Raw token amount for quote action.",
            },
            "payload": {
                "type": "object",
                "description": "JSON body for POST composer_intent, composer_yolo, or zap_plan.",
            },
        },
    }

    def __init__(
        self,
        base_url: str = DEFAULT_FTL_BASE_URL,
        http_transport: HttpTransport = default_http_transport,
        timeout: float = 30.0,
        user_agent: str = DEFAULT_USER_AGENT,
        name: Optional[str] = None,
    ) -> None:
        if name:
            self.name = name
        self.base_url = normalize_base_url(base_url)
        self.http_transport = http_transport
        self.timeout = timeout
        self.user_agent = user_agent

    @staticmethod
    def _clamp_limit(limit: Optional[int]) -> Optional[int]:
        if limit is None:
            return None
        val = int(limit)
        if val < 1:
            raise ValueError("limit must be a positive integer.")
        return min(val, 200)

    def _run(
        self,
        action: str = "feed",
        limit: Optional[int] = None,
        venue: Optional[str] = None,
        chain: str = "solana",
        program: Optional[str] = None,
        filter: Optional[str] = None,
        input_mint: Optional[str] = None,
        output_mint: Optional[str] = None,
        inputMint: Optional[str] = None,
        outputMint: Optional[str] = None,
        amount: Optional[Union[str, int]] = None,
        payload: Optional[Dict[str, Any]] = None,
    ) -> str:
        if action not in FTL_ACTIONS:
            raise ValueError(f'Unsupported FTL action "{action}".')

        method = "GET"
        path = ""
        params: Dict[str, str] = {}
        body: Optional[str] = None

        if action == "feed":
            path = "/api/feed"
            params["chain"] = (chain or "solana").strip()
            clamped = self._clamp_limit(limit if limit is not None else 20)
            if clamped is not None:
                params["limit"] = str(clamped)
            if venue:
                clean_venue = venue.strip()
                if not _VENUE_RE.match(clean_venue):
                    raise ValueError("Invalid FTL venue slug.")
                params["venue"] = clean_venue
        elif action == "hot":
            path = "/api/tokens/hot"
            clamped = self._clamp_limit(limit if limit is not None else 20)
            if clamped is not None:
                params["limit"] = str(clamped)
        elif action == "venues":
            path = "/api/venues/solana"
        elif action == "leaderboard":
            path = "/api/leaderboard/wallets"
            params["chain"] = (chain or "solana").strip()
        elif action == "status":
            path = "/api/status"
        elif action == "programs":
            path = "/api/programs"
            if filter:
                params["filter"] = filter.strip()
        elif action == "composer_health":
            path = "/api/composer/health"
        elif action == "composer_learn":
            clean_prog = str(program or "").strip()
            if not _PUBKEY_RE.match(clean_prog):
                raise ValueError("composer_learn requires a valid base58 Solana program pubkey.")
            method = "POST"
            path = f"/api/composer/learn/{clean_prog}"
            body = json.dumps(payload or {})
        elif action == "composer_intent":
            method = "POST"
            path = "/api/composer/intent"
            body = json.dumps(payload or {})
        elif action == "composer_yolo":
            method = "POST"
            path = "/api/composer/yolo"
            body = json.dumps(payload or {})
        elif action == "quote":
            in_mint = str(input_mint or inputMint or "").strip()
            out_mint = str(output_mint or outputMint or "").strip()
            if not in_mint or not out_mint or amount is None:
                raise ValueError("quote action requires input_mint, output_mint, and amount.")
            if not _PUBKEY_RE.match(in_mint) or not _PUBKEY_RE.match(out_mint):
                raise ValueError("input_mint and output_mint must be valid base58 mint addresses.")
            path = "/api/solana/quote"
            params["inputMint"] = in_mint
            params["outputMint"] = out_mint
            params["amount"] = str(amount)
        elif action == "zap_plan":
            method = "POST"
            path = "/api/solana/zap/plan"
            body = json.dumps(payload or {})

        qs = urllib.parse.urlencode(params)
        url = f"{self.base_url}{path}{f'?{qs}' if qs else ''}"
        headers = {
            "Accept": "application/json",
            "User-Agent": self.user_agent,
        }
        if method == "POST":
            headers["Content-Type"] = "application/json"

        resp = self.http_transport(method, url, headers, body, self.timeout)
        try:
            data: Any = json.loads(resp.body)
        except Exception:
            data = resp.body

        return json.dumps(
            {
                "ok": 200 <= resp.status < 300,
                "status": resp.status,
                "action": action,
                "url": url,
                "data": data,
            }
        )
