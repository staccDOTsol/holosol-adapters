"""CrewAI BaseTool adapters for Holosol A2A auto-discovery, /x402/claim, and 14-chain SuperRPC."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Type, Union

from .client import HolosolA2AClient
from .models import ClaimError, DiscoveryError, HolosolRpcError, PaymentRequiredError

try:  # pragma: no cover - optional runtime integration
    from crewai.tools import BaseTool as _CrewAIBaseTool
    CREWAI_AVAILABLE = True
except ImportError:
    CREWAI_AVAILABLE = False

    class _CrewAIBaseTool:  # type: ignore[no-redef]
        """Lightweight zero-dependency fallback matching CrewAI's BaseTool interface."""

        name: str = ""
        description: str = ""
        args_schema: Optional[Any] = None

        def __init__(self, **kwargs: Any) -> None:
            for key, value in kwargs.items():
                setattr(self, key, value)

        def _run(self, *args: Any, **kwargs: Any) -> str:
            raise NotImplementedError

        def run(self, *args: Any, **kwargs: Any) -> str:
            return self._run(*args, **kwargs)


try:  # pragma: no cover - optional runtime integration
    from pydantic import BaseModel as _PydanticBaseModel
    from pydantic import Field as _PydanticField
    PYDANTIC_AVAILABLE = True
except ImportError:
    PYDANTIC_AVAILABLE = False
    _PydanticBaseModel = None
    _PydanticField = None


def _json_dumps(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), sort_keys=True)


def _parse_params_arg(params: Any) -> Any:
    if params is None or params == "":
        return []
    if isinstance(params, str):
        text = params.strip()
        if not text:
            return []
        return json.loads(text)
    return params


if PYDANTIC_AVAILABLE and _PydanticBaseModel is not None:  # pragma: no cover

    class DiscoverArgs(_PydanticBaseModel):
        force_refresh: bool = _PydanticField(
            default=False,
            description="Force a fresh fetch of https://holosol.xyz/.well-known/agent-card.json.",
        )
        include_x402_manifest: bool = _PydanticField(
            default=False,
            description="Also fetch /.well-known/x402.json payment asset details.",
        )

    class ClaimSessionArgs(_PydanticBaseModel):
        chain: str = _PydanticField(
            description="Chain where payment was sent (solana, base, ethereum, arbitrum, optimism, polygon, avalanche, bnb, monad, sei, xlayer, hyperevm, elysium, or robinhood)."
        )
        tx_hash: str = _PydanticField(
            description="On-chain transaction signature (Solana) or 0x transaction hash (EVM) paying native gas, USDC, USDT, USDG, or NOFLOWERS to Holosol treasury."
        )

    class RpcCallArgs(_PydanticBaseModel):
        chain: str = _PydanticField(
            description="Target chain slug, alias, CAIP-2 ID, or chain ID across all 14 Holosol chains."
        )
        method: str = _PydanticField(
            description="JSON-RPC method name (e.g. getVersion, getSlot, getMultipleAccounts, eth_chainId, eth_getLogs)."
        )
        params: Optional[Union[List[Any], Dict[str, Any], str]] = _PydanticField(
            default=None,
            description="JSON-RPC params array/object or JSON-encoded string.",
        )
        session_token: Optional[str] = _PydanticField(
            default=None,
            description="Optional override Zero-SDK session token for /s/<token> routing.",
        )

    class PriceEstimateArgs(_PydanticBaseModel):
        method: str = _PydanticField(
            description="JSON-RPC method name to price (e.g. getMultipleAccounts, eth_getLogs, getBlocks)."
        )
        params: Optional[Union[List[Any], Dict[str, Any], str]] = _PydanticField(
            default=None,
            description="JSON-RPC params array/object or JSON-encoded string.",
        )

else:

    class DiscoverArgs:
        schema: Dict[str, Any] = {
            "type": "object",
            "properties": {
                "force_refresh": {"type": "boolean", "default": False},
                "include_x402_manifest": {"type": "boolean", "default": False},
            },
        }

    class ClaimSessionArgs:
        schema: Dict[str, Any] = {
            "type": "object",
            "properties": {
                "chain": {"type": "string"},
                "tx_hash": {"type": "string"},
            },
            "required": ["chain", "tx_hash"],
        }

    class RpcCallArgs:
        schema: Dict[str, Any] = {
            "type": "object",
            "properties": {
                "chain": {"type": "string"},
                "method": {"type": "string"},
                "params": {"type": ["array", "object", "string", "null"]},
                "session_token": {"type": ["string", "null"]},
            },
            "required": ["chain", "method"],
        }

    class PriceEstimateArgs:
        schema: Dict[str, Any] = {
            "type": "object",
            "properties": {
                "method": {"type": "string"},
                "params": {"type": ["array", "object", "string", "null"]},
            },
            "required": ["method"],
        }


class HolosolDiscoverTool(_CrewAIBaseTool):
    """CrewAI tool that auto-discovers Holosol capabilities from /.well-known/agent-card.json."""

    name: str = "holosol_discover_agent_card"
    description: str = (
        "Auto-discover Holosol SuperRPC's A2A Agent Card from /.well-known/agent-card.json "
        "(14 chains, 100x+ uncapped limits, live dynamic credit pricing, x402 v2 assets, and "
        "Zero-SDK /x402/claim plain-URL instructions)."
    )
    args_schema: Type[Any] = DiscoverArgs

    def __init__(self, client: Optional[HolosolA2AClient] = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._client = client or HolosolA2AClient()

    def _run(self, force_refresh: bool = False, include_x402_manifest: bool = False) -> str:
        try:
            card = self._client.discover(force_refresh=force_refresh)
            out: Dict[str, Any] = {"ok": True, "agentCard": card.summary()}
            if include_x402_manifest:
                x402 = self._client.discover_x402(force_refresh=force_refresh)
                out["x402"] = {
                    "x402Version": x402.get("x402Version", 2),
                    "resourceCount": len(x402.get("resources") or []),
                    "acceptCount": len(x402.get("accepts") or []),
                }
            return _json_dumps(out)
        except DiscoveryError as exc:
            return _json_dumps({"ok": False, "error": "discovery_error", "message": str(exc)})


class HolosolClaimSessionTool(_CrewAIBaseTool):
    """CrewAI tool that claims a Zero-SDK /s/<token> universal session via POST /x402/claim."""

    name: str = "holosol_claim_session"
    description: str = (
        "Claim a universal Holosol Zero-SDK plain-URL session via POST /x402/claim using an "
        "on-chain payment tx hash/sig on any of the 14 supported chains (native gas, USDC, "
        "USDT, USDG, or NOFLOWERS). Automatically activates /s/<token> URLs for subsequent RPC calls."
    )
    args_schema: Type[Any] = ClaimSessionArgs

    def __init__(self, client: Optional[HolosolA2AClient] = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._client = client or HolosolA2AClient()

    def _run(self, chain: str, tx_hash: str) -> str:
        try:
            res = self._client.claim_session(chain=chain, tx_hash=tx_hash, activate=True)
            return _json_dumps({"ok": True, "session": res.to_dict()})
        except (ClaimError, ValueError) as exc:
            return _json_dumps({"ok": False, "error": "claim_error", "message": str(exc)})


class HolosolRpcTool(_CrewAIBaseTool):
    """CrewAI tool that executes JSON-RPC calls across all 14 Holosol chains."""

    name: str = "holosol_rpc_call"
    description: str = (
        "Execute a JSON-RPC 2.0 call across any of Holosol's 14 chains (Solana + 13 EVM chains "
        "including Base, Ethereum, Arbitrum, Optimism, Polygon, Avalanche, BNB, Monad, Sei, "
        "X Layer, HyperEVM, Elysium, Robinhood 4663). Supports 100x+ uncapped methods "
        "(getMultipleAccounts 10k, eth_getLogs 500k), Zero-SDK /s/<token> sessions, 5-call free "
        "dev trial, and x402 v2 automatic payments."
    )
    args_schema: Type[Any] = RpcCallArgs

    def __init__(self, client: Optional[HolosolA2AClient] = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._client = client or HolosolA2AClient()

    def _run(
        self,
        chain: str,
        method: str,
        params: Optional[Any] = None,
        session_token: Optional[str] = None,
    ) -> str:
        try:
            parsed_params = _parse_params_arg(params)
            resp = self._client.rpc_call(
                chain=chain,
                method=method,
                params=parsed_params,
                session_token=session_token,
            )
            return _json_dumps({"ok": True, "response": resp.to_dict()})
        except PaymentRequiredError as exc:
            return _json_dumps(
                {
                    "ok": False,
                    "error": "payment_required",
                    "statusCode": 402,
                    "message": str(exc),
                    "paymentRequired": exc.details.to_dict(),
                }
            )
        except (HolosolRpcError, ValueError, json.JSONDecodeError) as exc:
            return _json_dumps({"ok": False, "error": "rpc_error", "message": str(exc)})


class HolosolPriceEstimateTool(_CrewAIBaseTool):
    """CrewAI tool that estimates credits and USD cost from live Agent Card pricing."""

    name: str = "holosol_estimate_price"
    description: str = (
        "Estimate dynamic Holosol credits, auto-chunk count, and USD cost before calling large "
        "uncapped RPC queries such as 10k getMultipleAccounts or 500k eth_getLogs."
    )
    args_schema: Type[Any] = PriceEstimateArgs

    def __init__(self, client: Optional[HolosolA2AClient] = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._client = client or HolosolA2AClient()

    def _run(self, method: str, params: Optional[Any] = None) -> str:
        try:
            parsed_params = _parse_params_arg(params)
            est = self._client.estimate_cost(method=method, params=parsed_params)
            return _json_dumps({"ok": True, "estimate": est})
        except (ValueError, json.JSONDecodeError) as exc:
            return _json_dumps({"ok": False, "error": "estimate_error", "message": str(exc)})


def get_crewai_tools(
    client: Optional[HolosolA2AClient] = None,
    **client_kwargs: Any,
) -> List[_CrewAIBaseTool]:
    """Build all 4 CrewAI tools sharing one HolosolA2AClient instance."""
    shared = client or HolosolA2AClient(**client_kwargs)
    return [
        HolosolDiscoverTool(client=shared),
        HolosolClaimSessionTool(client=shared),
        HolosolRpcTool(client=shared),
        HolosolPriceEstimateTool(client=shared),
    ]
