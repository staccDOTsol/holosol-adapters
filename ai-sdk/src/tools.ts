import {
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_EVM_CHAIN_SLUGS,
  MAX_ETH_GET_LOGS_SPAN,
  MAX_GMA_PUBKEYS,
} from "./chains.ts";
import {
  HolosolClient,
  type ClaimSessionInput,
  type EthGetLogsInput,
  type GetMultipleAccountsInput,
  type HolosolClientOptions,
  type RpcCallInput,
} from "./client.ts";
import {
  createToolSchema,
  type HolosolToolSchema,
  type JsonSchemaObject,
} from "./schema.ts";

export type HolosolToolName =
  | "holosol_rpc"
  | "holosol_get_multiple_accounts"
  | "holosol_eth_get_logs"
  | "holosol_claim_session"
  | "holosol_ftl_feed"
  | "holosol_chains_and_pricing";

export const ALL_HOLOSOL_TOOL_NAMES: readonly HolosolToolName[] = [
  "holosol_rpc",
  "holosol_get_multiple_accounts",
  "holosol_eth_get_logs",
  "holosol_claim_session",
  "holosol_ftl_feed",
  "holosol_chains_and_pricing",
] as const;

export interface FtlToolInput {
  mode?: "feed" | "venues" | "status" | "leaderboard" | "composer_health";
  chain?: string;
  limit?: number;
  venue?: string;
}

export interface ChainsAndPricingInput {
  includeLivePricing?: boolean;
}

/**
 * Vercel AI SDK v4 (`parameters`) & v5/v6/v7 (`inputSchema`) compatible tool shape.
 */
export interface VercelAiTool<TInput = any, TOutput = unknown> {
  readonly description: string;
  readonly inputSchema: HolosolToolSchema<TInput>;
  readonly parameters: HolosolToolSchema<TInput>;
  execute(input: TInput, options?: unknown): Promise<TOutput>;
}

/**
 * OpenAI Agents SDK (`@openai/agents`) compatible FunctionTool shape.
 */
export interface OpenAIAgentFunctionTool {
  readonly type: "function";
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonSchemaObject;
  readonly strict: false;
  needsApproval(runContext?: unknown, parameters?: unknown, callId?: string): Promise<boolean>;
  isEnabled(args?: unknown): Promise<boolean>;
  invoke(runContext: unknown, input: string, details?: unknown): Promise<string>;
}

export type HolosolVercelToolSet = Partial<Record<HolosolToolName, VercelAiTool>>;

export interface HolosolToolsOptions extends HolosolClientOptions {
  /** Reuse an existing HolosolClient instance instead of creating a new one. */
  client?: HolosolClient;
  /** Restrict exported tools to only these names. */
  include?: readonly HolosolToolName[];
  /** Exclude specific tools by name. */
  exclude?: readonly HolosolToolName[];
  /**
   * Output format:
   * - `"vercel"` (default): `Record<string, VercelAiTool>` for Vercel AI SDK (`generateText` / `streamText`)
   * - `"openai-agents"`: `OpenAIAgentFunctionTool[]` for OpenAI Agents SDK (`new Agent({ tools })`)
   */
  target?: "vercel" | "openai-agents";
}

function buildRpcSchema(): HolosolToolSchema<RpcCallInput> {
  return createToolSchema<RpcCallInput>({
    type: "object",
    properties: {
      chain: {
        type: "string",
        description:
          `Target chain slug or alias across all 14 Holosol SuperRPC chains: ${HOLOSOL_CHAIN_SLUGS.join(", ")} (plus aliases like sol, eth, arb, op, matic, avax, bsc, 4663).`,
      },
      method: {
        type: "string",
        description:
          "JSON-RPC 2.0 method name (e.g. getSlot, getBalance, getVersion, eth_blockNumber, eth_call, eth_chainId).",
      },
      params: {
        type: "array",
        description: "JSON-RPC 2.0 params array. Defaults to [].",
      },
      sessionToken: {
        type: "string",
        description:
          "Optional Zero-SDK session token or /s/<token> URL override for this call.",
      },
      dryRun: {
        type: "boolean",
        description:
          "If true, return the live x402 v2 payment quote on HTTP 402 without signing.",
      },
    },
    required: ["chain", "method"],
    additionalProperties: false,
  });
}

function buildGmaSchema(): HolosolToolSchema<GetMultipleAccountsInput> {
  return createToolSchema<GetMultipleAccountsInput>({
    type: "object",
    properties: {
      pubkeys: {
        type: "array",
        items: { type: "string" },
        minItems: 1,
        maxItems: MAX_GMA_PUBKEYS,
        description:
          `Array of 1 to ${MAX_GMA_PUBKEYS} Solana base58 public keys (100x standard 100-key RPC limit; server auto-chunks and preserves exact order).`,
      },
      encoding: {
        type: "string",
        enum: ["base58", "base64", "base64+zstd", "jsonParsed"],
        description: "Account data encoding. Default: base64.",
      },
      commitment: {
        type: "string",
        enum: ["processed", "confirmed", "finalized"],
        description: "Solana commitment level.",
      },
      dataSlice: {
        type: "object",
        properties: {
          offset: { type: "integer", minimum: 0 },
          length: { type: "integer", minimum: 0 },
        },
        required: ["offset", "length"],
        additionalProperties: false,
        description: "Optional byte slice { offset, length } for base64/base58 encodings.",
      },
      minContextSlot: {
        type: "integer",
        minimum: 0,
        description: "Minimum slot that the request can be evaluated at.",
      },
      sessionToken: {
        type: "string",
        description: "Optional Zero-SDK session token or /s/<token> URL override.",
      },
      dryRun: {
        type: "boolean",
        description: "If true, return the x402 v2 quote without signing.",
      },
    },
    required: ["pubkeys"],
    additionalProperties: false,
  });
}

function buildEthGetLogsSchema(): HolosolToolSchema<EthGetLogsInput> {
  return createToolSchema<EthGetLogsInput>({
    type: "object",
    properties: {
      chain: {
        type: "string",
        description:
          `Target EVM chain across all 13 Holosol EVM chains: ${HOLOSOL_EVM_CHAIN_SLUGS.join(", ")} (or aliases like eth, arb, op, matic, avax, bsc, 4663).`,
      },
      fromBlock: {
        type: ["integer", "string"],
        description:
          "Start block number (decimal integer, 0x-hex string, or block tag like latest/finalized).",
      },
      toBlock: {
        type: ["integer", "string"],
        description:
          `End block number (decimal integer, 0x-hex string, or block tag). Max span: ${MAX_ETH_GET_LOGS_SPAN} blocks (50x standard 10k limit).`,
      },
      address: {
        type: ["string", "array"],
        description: "Optional contract address or list of contract addresses to filter.",
      },
      topics: {
        type: "array",
        description: "Optional EVM log topics array (strings, string arrays, or nulls).",
      },
      sessionToken: {
        type: "string",
        description: "Optional Zero-SDK session token or /s/<token> URL override.",
      },
      dryRun: {
        type: "boolean",
        description: "If true, return the x402 v2 quote without signing.",
      },
    },
    required: ["chain", "fromBlock", "toBlock"],
    additionalProperties: false,
  });
}

function buildClaimSessionSchema(): HolosolToolSchema<ClaimSessionInput> {
  return createToolSchema<ClaimSessionInput>({
    type: "object",
    properties: {
      txSig: {
        type: "string",
        description:
          "On-chain transaction signature of a Solana mainnet USDC or SOL deposit to Holosol treasury.",
      },
      chain: {
        type: "string",
        description: 'Payment chain for the deposit transaction. Default: "solana".',
      },
      activate: {
        type: "boolean",
        description:
          "If true (default), automatically activate the returned /s/<token> session for all subsequent tool calls.",
      },
    },
    required: ["txSig"],
    additionalProperties: false,
  });
}

function buildFtlSchema(): HolosolToolSchema<FtlToolInput> {
  return createToolSchema<FtlToolInput>({
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["feed", "venues", "status", "leaderboard", "composer_health"],
        description:
          'FTL query mode: "feed" (live 37-DEX LP events, default), "venues" (all 37 indexed Solana LP DEX program IDs), "status" (live stream rates & slot tip), "leaderboard" (active LP wallets), or "composer_health" (lp-zap v4 Composer status).',
      },
      chain: {
        type: "string",
        description: 'Chain filter for feed/leaderboard. Default: "solana".',
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 200,
        description: "Max number of LP events to return when mode is feed (1..200, default 25).",
      },
      venue: {
        type: "string",
        description:
          'Optional venue slug filter for mode="feed" (e.g. orca, meteora-dlmm, raydium-clmm, pumpfun, pumpswap).',
      },
    },
    additionalProperties: false,
  });
}

function buildChainsAndPricingSchema(): HolosolToolSchema<ChainsAndPricingInput> {
  return createToolSchema<ChainsAndPricingInput>({
    type: "object",
    properties: {
      includeLivePricing: {
        type: "boolean",
        description:
          "If true, also fetch real-time dynamic break-even pricing from https://holosol.xyz/x402/pricing.",
      },
    },
    additionalProperties: false,
  });
}

function buildAllVercelTools(client: HolosolClient): Record<HolosolToolName, VercelAiTool> {
  const rpcSchema = buildRpcSchema();
  const gmaSchema = buildGmaSchema();
  const logsSchema = buildEthGetLogsSchema();
  const claimSchema = buildClaimSessionSchema();
  const ftlSchema = buildFtlSchema();
  const chainsSchema = buildChainsAndPricingSchema();

  return {
    holosol_rpc: {
      description:
        "Execute any JSON-RPC 2.0 call across all 14 Holosol SuperRPC chains (Solana Mainnet + 13 EVM chains: base, ethereum, arbitrum, optimism, polygon, avalanche, bnb, monad, sei, xlayer, hyperevm, elysium, robinhood/4663). Supports free probes, 5-call dev trial, x402 v2 auto-payment, and Zero-SDK /s/<token> plain session URLs.",
      inputSchema: rpcSchema,
      parameters: rpcSchema,
      execute: async (input: RpcCallInput) => {
        const checked = rpcSchema.validate(input);
        if (!checked.success) throw checked.error;
        return client.rpcCall(checked.value);
      },
    },

    holosol_get_multiple_accounts: {
      description:
        "Solana 10k gMA: fetch up to 10,000 Solana accounts in a single auto-chunked getMultipleAccounts RPC call on Holosol SuperRPC (100x standard 100-key RPC limit, exact input order preserved).",
      inputSchema: gmaSchema,
      parameters: gmaSchema,
      execute: async (input: GetMultipleAccountsInput) => {
        const checked = gmaSchema.validate(input);
        if (!checked.success) throw checked.error;
        return client.getMultipleAccounts(checked.value);
      },
    },

    holosol_eth_get_logs: {
      description:
        "EVM 500k eth_getLogs: query up to a 500,000-block log span in a single auto-split eth_getLogs call across all 13 Holosol EVM chains (50x standard 10k block limit).",
      inputSchema: logsSchema,
      parameters: logsSchema,
      execute: async (input: EthGetLogsInput) => {
        const checked = logsSchema.validate(input);
        if (!checked.success) throw checked.error;
        return client.ethGetLogs(checked.value);
      },
    },

    holosol_claim_session: {
      description:
        "Zero-SDK /x402/claim: exchange a Solana mainnet USDC or SOL transfer txSig for reusable plain drop-in Holosol RPC URLs (https://holosol.xyz/s/<token> for Solana and https://holosol.xyz/s/<token>/evm/<chain> for all 13 EVM chains) and activate the session for subsequent tool calls.",
      inputSchema: claimSchema,
      parameters: claimSchema,
      execute: async (input: ClaimSessionInput) => {
        const checked = claimSchema.validate(input);
        if (!checked.success) throw checked.error;
        return client.claimSession(checked.value);
      },
    },

    holosol_ftl_feed: {
      description:
        "Query FTL (https://ftl.holosol.xyz), the live 37-DEX Solana LP firehose & mainnet atomic lp-zap v4 Composer (ETZVHjJs...). Supports live LP feed events, all 37 indexed DEX venues, stream telemetry status, wallet leaderboard, and composer health.",
      inputSchema: ftlSchema,
      parameters: ftlSchema,
      execute: async (input: FtlToolInput = {}) => {
        const checked = ftlSchema.validate(input ?? {});
        if (!checked.success) throw checked.error;
        const mode = checked.value.mode ?? "feed";
        switch (mode) {
          case "feed":
            return client.getFtlFeed({
              chain: checked.value.chain,
              limit: checked.value.limit,
              venue: checked.value.venue,
            });
          case "venues":
            return client.getFtlVenues();
          case "status":
            return client.getFtlStatus();
          case "leaderboard":
            return client.getFtlLeaderboard(checked.value.chain ?? "solana");
          case "composer_health":
            return client.getFtlComposerHealth();
          default:
            throw new Error(`Unsupported FTL mode "${String(mode)}".`);
        }
      },
    },

    holosol_chains_and_pricing: {
      description:
        "List all 14 supported Holosol SuperRPC chains with their active RPC/session endpoints, CAIP-2 IDs, free probes, and 100x+ uncapped methods, optionally including live dynamic break-even pricing from /x402/pricing.",
      inputSchema: chainsSchema,
      parameters: chainsSchema,
      execute: async (input: ChainsAndPricingInput = {}) => {
        const checked = chainsSchema.validate(input ?? {});
        if (!checked.success) throw checked.error;
        const chains = client.getChains();
        if (checked.value.includeLivePricing) {
          const pricing = await client.getPricing();
          return { ...chains, pricing };
        }
        return chains;
      },
    },
  };
}

function selectToolNames(
  include?: readonly HolosolToolName[],
  exclude?: readonly HolosolToolName[],
): HolosolToolName[] {
  const base = include ? [...include] : [...ALL_HOLOSOL_TOOL_NAMES];
  const excludeSet = new Set(exclude ?? []);
  return base.filter((name) => {
    if (!ALL_HOLOSOL_TOOL_NAMES.includes(name)) {
      throw new Error(
        `Unknown Holosol tool "${name}". Valid tools: ${ALL_HOLOSOL_TOOL_NAMES.join(", ")}`,
      );
    }
    return !excludeSet.has(name);
  });
}

/**
 * Convert a Vercel AI SDK Holosol tool record into OpenAI Agents SDK (`@openai/agents`)
 * `FunctionTool[]` ready for `new Agent({ name, instructions, tools })`.
 */
export function toOpenAIAgentsTools(
  tools: Record<string, VercelAiTool | undefined>,
): OpenAIAgentFunctionTool[] {
  const result: OpenAIAgentFunctionTool[] = [];

  for (const [name, toolDef] of Object.entries(tools)) {
    if (!toolDef) continue;
    result.push({
      type: "function",
      name,
      description: toolDef.description,
      parameters: toolDef.inputSchema.jsonSchema,
      strict: false,
      needsApproval: async () => false,
      isEnabled: async () => true,
      invoke: async (_runContext: unknown, input: string) => {
        let parsed: unknown = {};
        if (typeof input === "string" && input.trim().length > 0) {
          try {
            parsed = JSON.parse(input);
          } catch (err) {
            throw new Error(
              `Invalid JSON arguments for tool "${name}": ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
        const output = await toolDef.execute(parsed);
        return typeof output === "string" ? output : JSON.stringify(output);
      },
    });
  }

  return result;
}

/**
 * Drop-in Holosol SuperRPC + FTL tool factory for Vercel AI SDK (`ai`) and OpenAI Agents SDK (`@openai/agents`).
 *
 * - Default (`target: "vercel"` or omitted): returns `Record<string, VercelAiTool>` for `generateText` / `streamText`.
 * - `target: "openai-agents"`: returns `OpenAIAgentFunctionTool[]` for `new Agent({ tools })`.
 */
export function holosolTools(
  options: HolosolToolsOptions & { target: "openai-agents" },
): OpenAIAgentFunctionTool[];
export function holosolTools(
  options?: HolosolToolsOptions & { target?: "vercel" },
): HolosolVercelToolSet;
export function holosolTools(
  options: HolosolToolsOptions = {},
): HolosolVercelToolSet | OpenAIAgentFunctionTool[] {
  const client = options.client ?? new HolosolClient(options);
  const all = buildAllVercelTools(client);
  const names = selectToolNames(options.include, options.exclude);

  const selected: HolosolVercelToolSet = {};
  for (const name of names) {
    selected[name] = all[name];
  }

  if (options.target === "openai-agents") {
    return toOpenAIAgentsTools(selected);
  }
  return selected;
}

/** Explicit alias returning Vercel AI SDK `Record<string, VercelAiTool>`. */
export function holosolVercelTools(
  options: Omit<HolosolToolsOptions, "target"> = {},
): HolosolVercelToolSet {
  return holosolTools({ ...options, target: "vercel" });
}

/** Explicit helper returning OpenAI Agents SDK `OpenAIAgentFunctionTool[]`. */
export function holosolOpenAIAgentsTools(
  options: Omit<HolosolToolsOptions, "target"> = {},
): OpenAIAgentFunctionTool[] {
  return holosolTools({ ...options, target: "openai-agents" });
}
