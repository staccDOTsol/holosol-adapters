"""AutoGen v0.4 (FunctionTool) and AG2 / AutoGen v0.2 tools for Holosol A2A SuperRPC."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Sequence, Union

from .client import HolosolA2AClient
from .models import ClaimError, DiscoveryError, HolosolRpcError, PaymentRequiredError

try:  # pragma: no cover - optional runtime integration
    from autogen_core.tools import FunctionTool as _AutoGenFunctionTool
    AUTOGEN_V04_AVAILABLE = True
except ImportError:
    AUTOGEN_V04_AVAILABLE = False
    _AutoGenFunctionTool = None


def _json_dumps(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), sort_keys=True)


def _parse_json_arg(val: Any, default: Any) -> Any:
    if val is None or val == "":
        return default
    if isinstance(val, str):
        text = val.strip()
        if not text:
            return default
        return json.loads(text)
    return val


@dataclass(frozen=True)
class AutoGenToolSpec:
    """Zero-dependency representation of an AutoGen / OpenAI function tool."""

    name: str
    description: str
    func: Callable[..., str]
    parameters: Dict[str, Any]

    def __call__(self, *args: Any, **kwargs: Any) -> str:
        return self.func(*args, **kwargs)

    def run(self, **kwargs: Any) -> str:
        return self.func(**kwargs)

    def to_openai_schema(self) -> Dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }


class HolosolAutoGenToolkit:
    """Shared-client AutoGen v0.4 and AG2/v0.2 toolkit for Holosol 14-chain SuperRPC."""

    def __init__(
        self,
        client: Optional[HolosolA2AClient] = None,
        **client_kwargs: Any,
    ) -> None:
        self.client = client or HolosolA2AClient(**client_kwargs)

    def holosol_discover(
        self,
        force_refresh: bool = False,
        include_x402_manifest: bool = False,
    ) -> str:
        """Auto-discover Holosol A2A Agent Card (/.well-known/agent-card.json) and capabilities."""
        try:
            card = self.client.discover(force_refresh=force_refresh)
            out: Dict[str, Any] = {"ok": True, "agentCard": card.summary()}
            if include_x402_manifest:
                x402 = self.client.discover_x402(force_refresh=force_refresh)
                out["x402"] = {
                    "x402Version": x402.get("x402Version", 2),
                    "resourceCount": len(x402.get("resources") or []),
                    "acceptCount": len(x402.get("accepts") or []),
                }
            return _json_dumps(out)
        except DiscoveryError as exc:
            return _json_dumps({"ok": False, "error": "discovery_error", "message": str(exc)})

    def holosol_claim_session(self, chain: str, tx_hash: str) -> str:
        """Claim a universal Zero-SDK /s/<token> session via POST /x402/claim across 14 chains."""
        try:
            res = self.client.claim_session(chain=chain, tx_hash=tx_hash, activate=True)
            return _json_dumps({"ok": True, "session": res.to_dict()})
        except (ClaimError, ValueError) as exc:
            return _json_dumps({"ok": False, "error": "claim_error", "message": str(exc)})

    def holosol_rpc_call(
        self,
        chain: str,
        method: str,
        params: Optional[Union[List[Any], Dict[str, Any], str]] = None,
        session_token: Optional[str] = None,
    ) -> str:
        """Execute any JSON-RPC 2.0 call across all 14 Holosol chains (Zero-SDK or x402 v2)."""
        try:
            parsed = _parse_json_arg(params, [])
            resp = self.client.rpc_call(
                chain=chain,
                method=method,
                params=parsed,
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

    def holosol_eth_get_logs(
        self,
        chain: str,
        from_block: Union[int, str],
        to_block: Union[int, str],
        address: Optional[Union[str, Sequence[str]]] = None,
        topics: Optional[Union[Sequence[Any], str]] = None,
    ) -> str:
        """Query auto-split eth_getLogs up to 500,000 blocks across any of the 13 Holosol EVM chains."""
        try:
            parsed_topics = _parse_json_arg(topics, None)
            resp = self.client.eth_get_logs(
                chain=chain,
                from_block=from_block,
                to_block=to_block,
                address=address,
                topics=parsed_topics,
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

    def holosol_get_multiple_accounts(
        self,
        pubkeys: Union[Sequence[str], str],
        encoding: str = "base64",
    ) -> str:
        """Query auto-chunked Solana getMultipleAccounts for up to 10,000 accounts in one call."""
        try:
            parsed_keys = _parse_json_arg(pubkeys, [])
            resp = self.client.get_multiple_accounts(parsed_keys, encoding=encoding)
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

    def holosol_estimate_price(
        self,
        method: str,
        params: Optional[Union[List[Any], Dict[str, Any], str]] = None,
    ) -> str:
        """Estimate Holosol credits and USD cost from live Agent Card pricing."""
        try:
            parsed = _parse_json_arg(params, [])
            est = self.client.estimate_cost(method=method, params=parsed)
            return _json_dumps({"ok": True, "estimate": est})
        except (ValueError, json.JSONDecodeError) as exc:
            return _json_dumps({"ok": False, "error": "estimate_error", "message": str(exc)})

    def tool_specs(self) -> List[AutoGenToolSpec]:
        """Return typed AutoGenToolSpec descriptors for all 6 Holosol agent tools."""
        return [
            AutoGenToolSpec(
                name="holosol_discover",
                description=(
                    "Auto-discover Holosol SuperRPC A2A Agent Card (/.well-known/agent-card.json) "
                    "for 14 chains, uncapped limits, live dynamic pricing, and Zero-SDK /x402/claim."
                ),
                func=self.holosol_discover,
                parameters={
                    "type": "object",
                    "properties": {
                        "force_refresh": {"type": "boolean", "default": False},
                        "include_x402_manifest": {"type": "boolean", "default": False},
                    },
                },
            ),
            AutoGenToolSpec(
                name="holosol_claim_session",
                description=(
                    "Claim a universal Zero-SDK plain-URL session via POST /x402/claim on any of "
                    "the 14 chains (native gas, USDC, USDT, USDG, NOFLOWERS) and activate /s/<token>."
                ),
                func=self.holosol_claim_session,
                parameters={
                    "type": "object",
                    "properties": {
                        "chain": {"type": "string"},
                        "tx_hash": {"type": "string"},
                    },
                    "required": ["chain", "tx_hash"],
                },
            ),
            AutoGenToolSpec(
                name="holosol_rpc_call",
                description=(
                    "Execute a JSON-RPC 2.0 call across all 14 Holosol chains using Zero-SDK "
                    "/s/<token> URLs, 5-call free dev trial, or x402 v2 automatic payments."
                ),
                func=self.holosol_rpc_call,
                parameters={
                    "type": "object",
                    "properties": {
                        "chain": {"type": "string"},
                        "method": {"type": "string"},
                        "params": {"type": ["array", "object", "string", "null"]},
                        "session_token": {"type": ["string", "null"]},
                    },
                    "required": ["chain", "method"],
                },
            ),
            AutoGenToolSpec(
                name="holosol_eth_get_logs",
                description=(
                    "Execute auto-split eth_getLogs up to 500,000 blocks across any of the 13 "
                    "Holosol EVM chains (including Base, Ethereum, Arbitrum, Robinhood 4663)."
                ),
                func=self.holosol_eth_get_logs,
                parameters={
                    "type": "object",
                    "properties": {
                        "chain": {"type": "string"},
                        "from_block": {"type": ["integer", "string"]},
                        "to_block": {"type": ["integer", "string"]},
                        "address": {"type": ["string", "array", "null"]},
                        "topics": {"type": ["array", "string", "null"]},
                    },
                    "required": ["chain", "from_block", "to_block"],
                },
            ),
            AutoGenToolSpec(
                name="holosol_get_multiple_accounts",
                description=(
                    "Execute auto-chunked Solana getMultipleAccounts for up to 10,000 pubkeys "
                    "in a single call."
                ),
                func=self.holosol_get_multiple_accounts,
                parameters={
                    "type": "object",
                    "properties": {
                        "pubkeys": {"type": ["array", "string"]},
                        "encoding": {"type": "string", "default": "base64"},
                    },
                    "required": ["pubkeys"],
                },
            ),
            AutoGenToolSpec(
                name="holosol_estimate_price",
                description=(
                    "Estimate Holosol credits, chunk count, and USD cost before running large "
                    "uncapped RPC methods."
                ),
                func=self.holosol_estimate_price,
                parameters={
                    "type": "object",
                    "properties": {
                        "method": {"type": "string"},
                        "params": {"type": ["array", "object", "string", "null"]},
                    },
                    "required": ["method"],
                },
            ),
        ]

    def as_function_tools(self) -> List[Any]:
        """Return AutoGen v0.4 FunctionTool instances when installed, else AutoGenToolSpec objects."""
        specs = self.tool_specs()
        if AUTOGEN_V04_AVAILABLE and _AutoGenFunctionTool is not None:  # pragma: no cover
            return [
                _AutoGenFunctionTool(spec.func, name=spec.name, description=spec.description)
                for spec in specs
            ]
        return specs

    def as_openai_schemas(self) -> List[Dict[str, Any]]:
        """Return OpenAI function-calling tool schemas for AutoGen / AG2 / Swarm."""
        return [spec.to_openai_schema() for spec in self.tool_specs()]

    def register_with_agents(self, caller_agent: Any, executor_agent: Any) -> List[str]:
        """Register all Holosol tools with AutoGen v0.2 / AG2 caller & executor agents."""
        registered: List[str] = []
        for spec in self.tool_specs():
            llm_decorator = caller_agent.register_for_llm(
                name=spec.name,
                description=spec.description,
            )
            exec_decorator = executor_agent.register_for_execution(name=spec.name)
            wrapped = llm_decorator(spec.func)
            exec_decorator(wrapped)
            registered.append(spec.name)
        return registered

    def dispatch_tool_call(
        self,
        name: str,
        arguments: Optional[Union[str, Dict[str, Any]]] = None,
    ) -> str:
        """Execute a tool by name with JSON string or dict arguments from an LLM tool call."""
        spec_map = {spec.name: spec for spec in self.tool_specs()}
        if name not in spec_map:
            return _json_dumps({"ok": False, "error": "unknown_tool", "message": f"Unknown tool: {name}"})
        try:
            kwargs = _parse_json_arg(arguments, {})
            if not isinstance(kwargs, dict):
                raise ValueError("Tool arguments must decode to a JSON object")
            return spec_map[name].run(**kwargs)
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            return _json_dumps({"ok": False, "error": "invalid_arguments", "message": str(exc)})


def get_autogen_tools(
    client: Optional[HolosolA2AClient] = None,
    **client_kwargs: Any,
) -> List[Any]:
    """Convenience factory returning AutoGen FunctionTools (or AutoGenToolSpec objects)."""
    return HolosolAutoGenToolkit(client=client, **client_kwargs).as_function_tools()
