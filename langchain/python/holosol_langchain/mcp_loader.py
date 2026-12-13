"""HolosolMcpLoader: Streamable-HTTP MCP client loading https://holosol.xyz/mcp into LangChain tools."""

from __future__ import annotations

import asyncio
import json
from typing import Any, Dict, List, Optional, Sequence

from .base import HolosolToolBase
from .chains import DEFAULT_HOLOSOL_BASE_URL, DEFAULT_HOLOSOL_MCP_URL, normalize_base_url
from .x402 import DEFAULT_USER_AGENT, HttpTransport, default_http_transport


def _parse_mcp_http_body(content_type: Optional[str], raw_text: str) -> Dict[str, Any]:
    ct = (content_type or "").lower()
    if "text/event-stream" in ct or raw_text.lstrip().startswith("data:"):
        last_json: Optional[Dict[str, Any]] = None
        for line in raw_text.splitlines():
            if line.startswith("data:"):
                payload = line[5:].strip()
                if not payload or payload == "[DONE]":
                    continue
                try:
                    parsed = json.loads(payload)
                    if isinstance(parsed, dict):
                        last_json = parsed
                except Exception:
                    continue
        if last_json is not None:
            return last_json
        raise ValueError("MCP streamable-http SSE response contained no JSON-RPC payload.")
    parsed = json.loads(raw_text)
    if not isinstance(parsed, dict):
        raise ValueError("MCP response body is not a JSON object.")
    return parsed


def _normalize_schema(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if isinstance(raw, dict) and raw.get("type") == "object" and isinstance(raw.get("properties"), dict):
        return raw
    return {"type": "object", "properties": {}, "additionalProperties": True}


class HolosolMcpTool(HolosolToolBase):
    def __init__(self, descriptor: Dict[str, Any], loader: "HolosolMcpLoader") -> None:
        self.name = str(descriptor["name"])
        self.description = str(
            descriptor.get("description")
            or f'Holosol MCP tool "{self.name}" via {loader.mcp_url}.'
        )
        self.args_schema = _normalize_schema(descriptor.get("inputSchema"))
        self._loader = loader

    def _run(self, **kwargs: Any) -> str:
        result = self._loader.call_tool(self.name, kwargs)
        if isinstance(result, str):
            return result
        return json.dumps(result)


class HolosolMcpLoader:
    def __init__(
        self,
        mcp_url: Optional[str] = None,
        base_url: str = DEFAULT_HOLOSOL_BASE_URL,
        protocol_version: str = "2025-03-26",
        client_name: str = "holosol-langchain-py",
        client_version: str = "0.1.0",
        http_transport: HttpTransport = default_http_transport,
        timeout: float = 30.0,
        user_agent: str = DEFAULT_USER_AGENT,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        base = normalize_base_url(base_url)
        self.mcp_url = mcp_url or (f"{base}/mcp" if base_url != DEFAULT_HOLOSOL_BASE_URL else DEFAULT_HOLOSOL_MCP_URL)
        self.manifest_url = f"{base}/.well-known/mcp.json"
        self.protocol_version = protocol_version
        self.client_name = client_name
        self.client_version = client_version
        self.http_transport = http_transport
        self.timeout = timeout
        self.user_agent = user_agent
        self.extra_headers = dict(headers or {})
        self._rpc_id = 0
        self._initialized = False
        self._mcp_session_id: Optional[str] = None
        self.server_info: Optional[Dict[str, Any]] = None

    def _post_jsonrpc(self, method: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        self._rpc_id += 1
        req_headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "User-Agent": self.user_agent,
            **self.extra_headers,
        }
        if self._mcp_session_id:
            req_headers["Mcp-Session-Id"] = self._mcp_session_id

        body = json.dumps(
            {
                "jsonrpc": "2.0",
                "id": self._rpc_id,
                "method": method,
                "params": params if params is not None else {},
            }
        )
        resp = self.http_transport("POST", self.mcp_url, req_headers, body, self.timeout)
        sid = resp.header("mcp-session-id")
        if sid:
            self._mcp_session_id = sid

        if not (200 <= resp.status < 300):
            raise RuntimeError(
                f"Holosol MCP HTTP {resp.status} on {method}: {resp.body[:300]}"
            )

        envelope = _parse_mcp_http_body(resp.header("content-type"), resp.body)
        if envelope.get("error"):
            err = envelope["error"]
            raise RuntimeError(
                f"Holosol MCP JSON-RPC error {err.get('code', -1)}: {err.get('message', 'Unknown error')}"
            )
        result = envelope.get("result")
        return result if isinstance(result, dict) else {}

    def initialize(self) -> Dict[str, Any]:
        result = self._post_jsonrpc(
            "initialize",
            {
                "protocolVersion": self.protocol_version,
                "capabilities": {},
                "clientInfo": {
                    "name": self.client_name,
                    "version": self.client_version,
                },
            },
        )
        self._initialized = True
        info = result.get("serverInfo")
        if isinstance(info, dict):
            self.server_info = info
        return result

    def list_tool_descriptors(self) -> List[Dict[str, Any]]:
        if not self._initialized:
            self.initialize()
        result = self._post_jsonrpc("tools/list", {})
        tools = result.get("tools")
        return tools if isinstance(tools, list) else []

    def fetch_manifest(self) -> Dict[str, Any]:
        resp = self.http_transport(
            "GET",
            self.manifest_url,
            {
                "Accept": "application/json",
                "User-Agent": self.user_agent,
                **self.extra_headers,
            },
            None,
            self.timeout,
        )
        if not (200 <= resp.status < 300):
            raise RuntimeError(
                f"Failed to fetch MCP manifest ({resp.status}) from {self.manifest_url}"
            )
        return json.loads(resp.body)

    def call_tool(self, name: str, arguments: Optional[Dict[str, Any]] = None) -> Any:
        if not self._initialized:
            self.initialize()
        result = self._post_jsonrpc(
            "tools/call",
            {
                "name": name,
                "arguments": arguments if arguments is not None else {},
            },
        )
        content = result.get("content")
        if isinstance(content, list) and content:
            texts = [
                item["text"]
                for item in content
                if isinstance(item, dict) and isinstance(item.get("text"), str)
            ]
            if len(texts) == 1:
                return texts[0]
            if len(texts) > 1:
                return "\n".join(texts)
        return result

    def load_tools(self, filter_names: Optional[Sequence[str]] = None) -> List[HolosolMcpTool]:
        descriptors = self.list_tool_descriptors()
        allow = set(filter_names) if filter_names is not None else None
        return [
            HolosolMcpTool(desc, self)
            for desc in descriptors
            if allow is None or desc.get("name") in allow
        ]

    async def aload_tools(
        self, filter_names: Optional[Sequence[str]] = None
    ) -> List[HolosolMcpTool]:
        return await asyncio.to_thread(self.load_tools, filter_names)
