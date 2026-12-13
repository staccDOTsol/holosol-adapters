"""HolosolRpcTool: 14-chain SuperRPC tool with x402 v2 and Zero-SDK /s/<token> support."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Sequence, Union

from .base import HolosolToolBase
from .chains import DEFAULT_HOLOSOL_BASE_URL, HOLOSOL_CHAIN_SLUGS
from .x402 import (
    DEFAULT_USER_AGENT,
    HolosolSessionStore,
    HttpTransport,
    PaymentSigner,
    default_http_transport,
    execute_holosol_rpc,
)


class HolosolRpcTool(HolosolToolBase):
    name = "holosol_rpc"
    description = (
        "Execute JSON-RPC calls across all 14 Holosol SuperRPC chains "
        "(Solana + 13 EVM chains including Base, Ethereum, Arbitrum, Optimism, Polygon, "
        "Avalanche, BNB, Monad, Sei, X Layer, HyperEVM, Elysium, Robinhood 4663). "
        "Supports 100x+ limits (10k getMultipleAccounts, 500k eth_getLogs), "
        "5-call free read trial, Zero-SDK /s/<token> URLs, and x402 v2 payment negotiation."
    )
    args_schema: Dict[str, Any] = {
        "type": "object",
        "required": ["method"],
        "additionalProperties": False,
        "properties": {
            "chain": {
                "type": "string",
                "description": (
                    f"Target chain slug or chainId (default: solana). "
                    f"Supported 14 chains: {', '.join(HOLOSOL_CHAIN_SLUGS)}."
                ),
                "enum": list(HOLOSOL_CHAIN_SLUGS),
            },
            "method": {
                "type": "string",
                "description": (
                    "JSON-RPC method name (e.g., getSlot, getVersion, getMultipleAccounts, "
                    "eth_chainId, eth_blockNumber, eth_getLogs)."
                ),
            },
            "params": {
                "type": "array",
                "description": "Optional JSON-RPC params array.",
                "items": {},
            },
            "session_token": {
                "type": "string",
                "description": "Optional Holosol Zero-SDK session token from /x402/claim.",
            },
        },
    }

    def __init__(
        self,
        base_url: str = DEFAULT_HOLOSOL_BASE_URL,
        default_chain: str = "solana",
        session_token: Optional[str] = None,
        session_store: Optional[HolosolSessionStore] = None,
        payment_signer: Optional[PaymentSigner] = None,
        preferred_networks: Sequence[str] = (
            "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
            "eip155:8453",
        ),
        http_transport: HttpTransport = default_http_transport,
        timeout: float = 30.0,
        user_agent: str = DEFAULT_USER_AGENT,
        extra_headers: Optional[Dict[str, str]] = None,
        name: Optional[str] = None,
    ) -> None:
        if name:
            self.name = name
        self.base_url = base_url
        self.default_chain = default_chain
        self.session_token = session_token
        self.session_store = session_store
        self.payment_signer = payment_signer
        self.preferred_networks = tuple(preferred_networks)
        self.http_transport = http_transport
        self.timeout = timeout
        self.user_agent = user_agent
        self.extra_headers = extra_headers

    def _run(
        self,
        method: str = "",
        chain: Optional[Union[str, int]] = None,
        params: Optional[List[Any]] = None,
        session_token: Optional[str] = None,
        sessionToken: Optional[str] = None,
    ) -> str:
        if not isinstance(method, str) or not method.strip():
            raise ValueError("HolosolRpcTool requires a non-empty 'method' string.")
        if params is not None and not isinstance(params, list):
            raise ValueError("HolosolRpcTool 'params' must be a list when provided.")

        tok = session_token or sessionToken or self.session_token
        result = execute_holosol_rpc(
            method=method.strip(),
            params=params if params is not None else [],
            chain=chain if chain is not None else self.default_chain,
            base_url=self.base_url,
            session_token=tok,
            session_store=self.session_store,
            payment_signer=self.payment_signer,
            preferred_networks=self.preferred_networks,
            http_transport=self.http_transport,
            timeout=self.timeout,
            user_agent=self.user_agent,
            extra_headers=self.extra_headers,
        )
        return json.dumps(result)
