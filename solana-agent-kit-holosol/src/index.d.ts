import type { Action, Plugin, SolanaAgentKit } from "solana-agent-kit";

export type HolosolChainSlug =
  | "solana"
  | "ethereum"
  | "base"
  | "arbitrum"
  | "optimism"
  | "polygon"
  | "avalanche"
  | "bnb"
  | "monad"
  | "sei"
  | "xlayer"
  | "hyperevm"
  | "elysium"
  | "robinhood";

export type HolosolEvmChainSlug = Exclude<HolosolChainSlug, "solana">;

export interface HolosolChainMeta {
  readonly slug: HolosolChainSlug;
  readonly kind: "solana" | "evm";
  readonly name: string;
  readonly caip2: string;
  readonly chainId: number | null;
  readonly chainIdHex: string | null;
  readonly rpcPath: string;
  readonly freeProbes: readonly string[];
  readonly acceptedClaimAssets: readonly string[];
}

export interface HolosolTelemetry {
  creditsRemaining: number | null;
  creditsRequired: number | null;
  creditsCharged: number | null;
  trialRemaining: number | null;
  feeUsd: number | null;
  priceUsdPerCredit: number | null;
  autoChunks: number | null;
  plane: string | null;
  cache: string | null;
}

export interface HolosolPaymentQuote {
  x402Version: number;
  resourceUrl: string | null;
  network: string;
  facilitator: string;
  facilitatorUrl: string | null;
  feePayer: string | null;
  zeroSolGas: boolean;
  memoIncluded: boolean;
  bazaarPresent: boolean;
  asset: string;
  symbol: string;
  amountAtomic: string;
  amountUsd: number | null;
  payTo: string;
  acceptsCount: number;
  dynamicPricing: Record<string, unknown> | null;
}

export interface HolosolPayHandlerInput {
  required: Record<string, unknown>;
  selection: Record<string, unknown>;
  quote: HolosolPaymentQuote;
  buildEnvelope: (payload: Record<string, unknown>) => Record<string, unknown>;
}

export type HolosolPayHandler = (
  input: HolosolPayHandlerInput
) => Promise<string | Record<string, unknown>> | string | Record<string, unknown>;

export interface HolosolPluginOptions {
  name?: string;
  holosolBaseUrl?: string;
  ftlBaseUrl?: string;
  sessionToken?: string | null;
  payHandler?: HolosolPayHandler | null;
  facilitator?: "auto" | "payai" | "kobaru" | "ultravioleta";
  asset?: "usdc" | "sol";
  network?: string;
  maxPaymentUsd?: number;
  simulateOnly?: boolean;
  baseFetch?: typeof fetch;
  onQuote?: (quote: HolosolPaymentQuote, required: Record<string, unknown>) => void;
  onPaymentResponse?: (paymentResponse: Record<string, unknown>, resp: Response) => void;
  deserializeTransaction?: (bytes: Uint8Array) => unknown;
  zod?: unknown;
}

export interface HolosolClaimInput {
  chain?: HolosolChainSlug | string;
  txSig?: string;
  txHash?: string;
  persistSession?: boolean;
}

export interface HolosolClaimResult {
  ok: true;
  chain: HolosolChainSlug;
  caip2: string;
  sessionToken: string;
  solanaUrl: string;
  evmUrls: Record<HolosolEvmChainSlug, string>;
  allUrls: Record<HolosolChainSlug, string>;
  credits: number | null;
  usdValue: number | null;
  asset: string | null;
  reused: boolean;
  treasury: unknown;
}

export interface HolosolGmaOptions {
  encoding?: "base64" | "base64+zstd" | "jsonParsed" | "base58";
  commitment?: "processed" | "confirmed" | "finalized";
  dataSlice?: { offset: number; length: number };
  minContextSlot?: number;
  clientChunkSize?: number | null;
  useSessionUrl?: boolean;
}

export interface HolosolGmaResult {
  chain: "solana";
  encoding: string;
  commitment: string;
  context: { slot: number } | null;
  value: Array<Record<string, unknown> | null>;
  count: number;
  nonNullCount: number;
  chunksRequested: number;
  usedZeroSdkSession: boolean;
  url: string;
  telemetry: HolosolTelemetry | null;
}

export interface HolosolRpcCallInput {
  chain?: HolosolChainSlug | string;
  method?: string;
  params?: unknown[];
  batch?: Array<{ id?: number | string; method: string; params?: unknown[] }> | null;
  id?: number | string;
  useSessionUrl?: boolean;
}

export interface HolosolRpcCallResult {
  chain: HolosolChainSlug;
  caip2: string;
  url: string;
  usedZeroSdkSession: boolean;
  result: unknown;
  raw: unknown;
  telemetry: HolosolTelemetry;
}

export interface FtlIntentInput {
  intent: string;
  payer?: string;
  execute?: boolean;
  signOnly?: boolean;
}

export interface FtlBatchInput {
  payer?: string;
  instructions: Array<Record<string, unknown>>;
  minOutChecks?: Array<Record<string, unknown>>;
  computeUnits?: number;
  priorityFeeMicroLamports?: number;
  execute?: boolean;
  signOnly?: boolean;
}

export interface HolosolPluginMethods {
  holosolGetMultipleAccounts(
    pubkeys: Array<string | { toBase58(): string }>,
    options?: HolosolGmaOptions
  ): Promise<HolosolGmaResult>;
  holosolClaimSession(input: HolosolClaimInput): Promise<HolosolClaimResult>;
  holosolRpcCall(input: HolosolRpcCallInput): Promise<HolosolRpcCallResult>;
  holosolGetLogs500k(input: {
    chain: HolosolEvmChainSlug | string;
    filter: Record<string, unknown>;
    useSessionUrl?: boolean;
  }): Promise<HolosolRpcCallResult>;
  holosolGetPricing(): Promise<Record<string, unknown>>;
  holosolGetDiscovery(): Promise<Record<string, unknown>>;
  holosolGetSessionUrl(chain?: HolosolChainSlug | string, token?: string): string;
  holosolGetAllSessionUrls(token?: string): {
    solanaUrl: string;
    evmUrls: Record<HolosolEvmChainSlug, string>;
    allUrls: Record<HolosolChainSlug, string>;
  };
  holosolSetSessionToken(token: string | null): {
    solanaUrl: string;
    evmUrls: Record<HolosolEvmChainSlug, string>;
    allUrls: Record<HolosolChainSlug, string>;
  } | null;
  ftlComposerInfo(): Promise<Record<string, unknown>>;
  ftlComposerIntent(input: FtlIntentInput): Promise<Record<string, unknown>>;
  ftlComposerYolo(input: FtlIntentInput): Promise<Record<string, unknown>>;
  ftlComposerBatch(input: FtlBatchInput): Promise<Record<string, unknown>>;
  ftlComposerLearn(programId: string): Promise<Record<string, unknown>>;
  ftlListVenues(): Promise<Record<string, unknown>>;
  ftlGetFeed(input?: { venue?: string; limit?: number }): Promise<Record<string, unknown>>;
}

export interface HolosolSolanaAgentPlugin extends Plugin {
  name: string;
  methods: HolosolPluginMethods;
  actions: Action[];
  initialize(agent: SolanaAgentKit): void;
}

export declare const HOLOSOL_BASE_URL: string;
export declare const HOLOSOL_SOLANA_RPC_URL: string;
export declare const FTL_BASE_URL: string;
export declare const FTL_LP_ZAP_PROGRAM_ID: "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ";
export declare const FTL_LP_ZAP_FEE_BPS: 1;
export declare const FTL_INDEXED_DEX_COUNT: 37;
export declare const HOLOSOL_MAX_GMA_KEYS: 10000;
export declare const HOLOSOL_CHAINS: Readonly<Record<HolosolChainSlug, HolosolChainMeta>>;
export declare const HOLOSOL_CHAIN_SLUGS: readonly HolosolChainSlug[];
export declare const HOLOSOL_EVM_CHAIN_SLUGS: readonly HolosolEvmChainSlug[];

export declare function createHolosolPlugin(options?: HolosolPluginOptions): HolosolSolanaAgentPlugin;
export declare function createHolosolFetch(options?: HolosolPluginOptions): typeof fetch & {
  getSessionToken(): string | null;
  setSessionToken(token: string | null): void;
};
export declare function createHolosolConnectionConfig(
  options?: HolosolPluginOptions & { commitment?: string }
): { endpoint: string; config: { commitment: string; fetch: typeof fetch } };
export declare function getHolosolRpcUrl(chain?: HolosolChainSlug | string, baseUrl?: string): string;
export declare function getHolosolSessionUrl(
  chain: HolosolChainSlug | string,
  sessionToken: string,
  baseUrl?: string
): string;
export declare function buildAllSessionUrls(
  sessionToken: string,
  baseUrl?: string
): {
  solanaUrl: string;
  evmUrls: Record<HolosolEvmChainSlug, string>;
  allUrls: Record<HolosolChainSlug, string>;
};
export declare function resolveHolosolChain(chain: string): HolosolChainMeta | null;
export declare function redactSecrets(input: string): string;

declare const HolosolPlugin: HolosolSolanaAgentPlugin;
export default HolosolPlugin;
