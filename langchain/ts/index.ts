export {
  DEFAULT_FTL_BASE_URL,
  DEFAULT_HOLOSOL_BASE_URL,
  DEFAULT_HOLOSOL_MCP_URL,
  HOLOSOL_CHAINS,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_TREASURY,
  buildAllSessionUrls,
  buildHolosolRpcUrl,
  normalizeBaseUrl,
  resolveHolosolChain,
  validateSessionToken,
  type ChainFamily,
  type HolosolChainSpec,
} from "./chains.ts";

export {
  HolosolSessionStore,
  decodeBase64Json,
  encodeBase64Json,
  encodePaymentSignatureHeader,
  executeHolosolRpc,
  parsePaymentRequired,
  selectPreferredAccept,
  type HolosolRpcCallResult,
  type HolosolRpcClientOptions,
  type HolosolSessionRecord,
  type X402PaymentRequired,
  type X402PaymentRequirement,
  type X402PaymentSigner,
  type X402SignerContext,
} from "./x402.ts";

export {
  HolosolLangChainToolBase,
  createHolosolToolNode,
  type JsonSchemaObject,
  type LangChainRunnableConfig,
  type LangChainToolCallInput,
  type OpenAIToolDefinition,
} from "./tool_base.ts";

export {
  HolosolRpcTool,
  type HolosolRpcToolInput,
  type HolosolRpcToolOptions,
} from "./rpc_tool.ts";

export {
  HolosolClaimTool,
  type HolosolClaimResult,
  type HolosolClaimToolInput,
  type HolosolClaimToolOptions,
} from "./claim_tool.ts";

export {
  HolosolMcpLoader,
  HolosolMcpTool,
  type HolosolMcpLoaderOptions,
  type McpToolDescriptor,
} from "./mcp_loader.ts";

export {
  FtlFeedTool,
  type FtlAction,
  type FtlFeedToolInput,
  type FtlFeedToolOptions,
} from "./ftl_tool.ts";

import { HolosolClaimTool } from "./claim_tool.ts";
import { FtlFeedTool } from "./ftl_tool.ts";
import { HolosolMcpLoader, type HolosolMcpTool } from "./mcp_loader.ts";
import { HolosolRpcTool } from "./rpc_tool.ts";
import { createHolosolToolNode, type HolosolLangChainToolBase } from "./tool_base.ts";
import { HolosolSessionStore, type X402PaymentSigner } from "./x402.ts";

export interface HolosolToolkitOptions {
  baseUrl?: string;
  mcpUrl?: string;
  ftlBaseUrl?: string;
  defaultChain?: string;
  sessionToken?: string;
  paymentSigner?: X402PaymentSigner;
  preferredNetworks?: readonly string[];
  fetchImpl?: typeof fetch;
  userAgent?: string;
  includeMcpTools?: boolean;
  mcpToolFilter?: readonly string[];
}

export interface HolosolLangGraphToolkit {
  sessionStore: HolosolSessionStore;
  rpcTool: HolosolRpcTool;
  claimTool: HolosolClaimTool;
  ftlTool: FtlFeedTool;
  mcpLoader: HolosolMcpLoader;
  mcpTools: HolosolMcpTool[];
  tools: HolosolLangChainToolBase<Record<string, unknown>>[];
  toolNode: ReturnType<typeof createHolosolToolNode>;
}

/**
 * Builds a unified LangChain/LangGraph toolkit sharing a single HolosolSessionStore
 * so a Zero-SDK session claimed by HolosolClaimTool is immediately used by HolosolRpcTool.
 */
export async function createHolosolLangGraphToolkit(
  opts: HolosolToolkitOptions = {},
): Promise<HolosolLangGraphToolkit> {
  const sessionStore = new HolosolSessionStore({
    baseUrl: opts.baseUrl,
    initialToken: opts.sessionToken,
  });

  const rpcTool = new HolosolRpcTool({
    baseUrl: opts.baseUrl,
    defaultChain: opts.defaultChain,
    sessionStore,
    paymentSigner: opts.paymentSigner,
    preferredNetworks: opts.preferredNetworks,
    fetchImpl: opts.fetchImpl,
    userAgent: opts.userAgent,
  });

  const claimTool = new HolosolClaimTool({
    baseUrl: opts.baseUrl,
    sessionStore,
    fetchImpl: opts.fetchImpl,
    userAgent: opts.userAgent,
  });

  const ftlTool = new FtlFeedTool({
    baseUrl: opts.ftlBaseUrl,
    fetchImpl: opts.fetchImpl,
    userAgent: opts.userAgent,
  });

  const mcpLoader = new HolosolMcpLoader({
    baseUrl: opts.baseUrl,
    mcpUrl: opts.mcpUrl,
    fetchImpl: opts.fetchImpl,
    userAgent: opts.userAgent,
  });

  const loadedMcpTools = opts.includeMcpTools
    ? await mcpLoader.loadTools({ filter: opts.mcpToolFilter })
    : [];

  const builtinNames = new Set([rpcTool.name, claimTool.name, ftlTool.name]);
  const mcpTools = loadedMcpTools.filter((t) => !builtinNames.has(t.name));

  const tools: HolosolLangChainToolBase<Record<string, unknown>>[] = [
    rpcTool,
    claimTool,
    ftlTool,
    ...mcpTools,
  ];

  return {
    sessionStore,
    rpcTool,
    claimTool,
    ftlTool,
    mcpLoader,
    mcpTools,
    tools,
    toolNode: createHolosolToolNode(tools),
  };
}

export function createHolosolLangChainTools(
  opts: Omit<HolosolToolkitOptions, "includeMcpTools" | "mcpToolFilter"> = {},
): [HolosolRpcTool, HolosolClaimTool, FtlFeedTool] {
  const sessionStore = new HolosolSessionStore({
    baseUrl: opts.baseUrl,
    initialToken: opts.sessionToken,
  });
  return [
    new HolosolRpcTool({
      baseUrl: opts.baseUrl,
      defaultChain: opts.defaultChain,
      sessionStore,
      paymentSigner: opts.paymentSigner,
      preferredNetworks: opts.preferredNetworks,
      fetchImpl: opts.fetchImpl,
      userAgent: opts.userAgent,
    }),
    new HolosolClaimTool({
      baseUrl: opts.baseUrl,
      sessionStore,
      fetchImpl: opts.fetchImpl,
      userAgent: opts.userAgent,
    }),
    new FtlFeedTool({
      baseUrl: opts.ftlBaseUrl,
      fetchImpl: opts.fetchImpl,
      userAgent: opts.userAgent,
    }),
  ];
}
