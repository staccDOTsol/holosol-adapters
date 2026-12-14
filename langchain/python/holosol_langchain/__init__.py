"""Holosol SuperRPC + FTL LangChain & LangGraph tools (Python)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Sequence

from .base import HolosolToolBase, create_holosol_tool_node
from .chains import (
    DEFAULT_AI_API_BASE,
    DEFAULT_FTL_BASE_URL,
    DEFAULT_HOLOSOL_BASE_URL,
    DEFAULT_HOLOSOL_MCP_URL,
    DEFAULT_SOLANA_RPC_URL,
    FALLBACK_SOLANA_RPC_URL,
    HOLOSOL_CHAINS,
    HOLOSOL_CHAIN_SLUGS,
    HOLOSOL_TREASURY,
    HOLOSOL_TRIAL_KEY_URL,
    HolosolChainSpec,
    build_all_session_urls,
    build_holosol_rpc_url,
    get_holosol_api_key,
    normalize_base_url,
    resolve_holosol_chain,
    resolve_solana_rpc_url,
    validate_session_token,
)
from .claim_tool import HolosolClaimTool
from .ftl_tool import FTL_ACTIONS, FtlFeedTool
from .mcp_loader import HolosolMcpLoader, HolosolMcpTool
from .rpc_tool import HolosolRpcTool
from .x402 import (
    DEFAULT_USER_AGENT,
    HolosolSessionRecord,
    HolosolSessionStore,
    HttpResponse,
    HttpTransport,
    PaymentSigner,
    claim_trial_key,
    decode_base64_json,
    default_http_transport,
    encode_base64_json,
    encode_payment_signature_header,
    execute_holosol_rpc,
    parse_payment_required,
    select_preferred_accept,
)


@dataclass
class HolosolLangGraphToolkit:
    session_store: HolosolSessionStore
    rpc_tool: HolosolRpcTool
    claim_tool: HolosolClaimTool
    ftl_tool: FtlFeedTool
    mcp_loader: HolosolMcpLoader
    mcp_tools: List[HolosolMcpTool]
    tools: List[HolosolToolBase]
    tool_node: Callable[[Dict[str, Any]], Dict[str, List[Dict[str, Any]]]]


def create_holosol_toolkit(
    base_url: str = DEFAULT_HOLOSOL_BASE_URL,
    mcp_url: Optional[str] = None,
    ftl_base_url: str = DEFAULT_FTL_BASE_URL,
    default_chain: str = "solana",
    session_token: Optional[str] = None,
    payment_signer: Optional[PaymentSigner] = None,
    preferred_networks: Sequence[str] = (
        "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        "eip155:8453",
    ),
    http_transport: HttpTransport = default_http_transport,
    include_mcp_tools: bool = False,
    mcp_tool_filter: Optional[Sequence[str]] = None,
) -> HolosolLangGraphToolkit:
    store = HolosolSessionStore(base_url=base_url, initial_token=session_token)
    rpc_tool = HolosolRpcTool(
        base_url=base_url,
        default_chain=default_chain,
        session_store=store,
        payment_signer=payment_signer,
        preferred_networks=preferred_networks,
        http_transport=http_transport,
    )
    claim_tool = HolosolClaimTool(
        base_url=base_url,
        session_store=store,
        http_transport=http_transport,
    )
    ftl_tool = FtlFeedTool(
        base_url=ftl_base_url,
        http_transport=http_transport,
    )
    mcp_loader = HolosolMcpLoader(
        mcp_url=mcp_url,
        base_url=base_url,
        http_transport=http_transport,
    )
    loaded_mcp_tools = (
        mcp_loader.load_tools(filter_names=mcp_tool_filter)
        if include_mcp_tools
        else []
    )
    builtin_names = {rpc_tool.name, claim_tool.name, ftl_tool.name}
    mcp_tools = [t for t in loaded_mcp_tools if t.name not in builtin_names]
    tools: List[HolosolToolBase] = [rpc_tool, claim_tool, ftl_tool, *mcp_tools]
    return HolosolLangGraphToolkit(
        session_store=store,
        rpc_tool=rpc_tool,
        claim_tool=claim_tool,
        ftl_tool=ftl_tool,
        mcp_loader=mcp_loader,
        mcp_tools=mcp_tools,
        tools=tools,
        tool_node=create_holosol_tool_node(tools),
    )


__version__ = "0.2.0"

__all__ = [
    "__version__",
    "DEFAULT_AI_API_BASE",
    "DEFAULT_FTL_BASE_URL",
    "DEFAULT_HOLOSOL_BASE_URL",
    "DEFAULT_HOLOSOL_MCP_URL",
    "DEFAULT_SOLANA_RPC_URL",
    "DEFAULT_USER_AGENT",
    "FALLBACK_SOLANA_RPC_URL",
    "FTL_ACTIONS",
    "FtlFeedTool",
    "HOLOSOL_CHAINS",
    "HOLOSOL_CHAIN_SLUGS",
    "HOLOSOL_TREASURY",
    "HOLOSOL_TRIAL_KEY_URL",
    "HolosolChainSpec",
    "HolosolClaimTool",
    "HolosolLangGraphToolkit",
    "HolosolMcpLoader",
    "HolosolMcpTool",
    "HolosolRpcTool",
    "HolosolSessionRecord",
    "HolosolSessionStore",
    "HolosolToolBase",
    "HttpResponse",
    "HttpTransport",
    "PaymentSigner",
    "build_all_session_urls",
    "build_holosol_rpc_url",
    "claim_trial_key",
    "create_holosol_tool_node",
    "create_holosol_toolkit",
    "decode_base64_json",
    "default_http_transport",
    "encode_base64_json",
    "encode_payment_signature_header",
    "execute_holosol_rpc",
    "get_holosol_api_key",
    "normalize_base_url",
    "parse_payment_required",
    "resolve_holosol_chain",
    "resolve_solana_rpc_url",
    "select_preferred_accept",
    "validate_session_token",
]
