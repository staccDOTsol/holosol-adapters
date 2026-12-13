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

export interface HolosolChainInfo {
  readonly slug: HolosolChainSlug;
  readonly name: string;
  readonly family: "solana" | "evm";
  readonly caip2: string;
  readonly chainId: number | null;
  readonly chainIdHex: string | null;
  readonly nativeSymbol: string;
  readonly rpcPath: string;
  readonly bareMetalEndpoint?: string;
  readonly wsEndpoint?: string;
  readonly grpcEndpoint?: string;
  readonly freeProbeMethod: string;
  readonly uncappedMethods: readonly string[];
}

export interface X402AcceptOption {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

export interface X402PaymentRequired {
  x402Version: number;
  error: string | null;
  resource: Record<string, unknown> | null;
  accepts: X402AcceptOption[];
  extensions: Record<string, unknown> | null;
  rawHeader: string | null;
  source: "header" | "body";
}

export interface X402PaymentPreferences {
  preferredNetwork?: string;
  preferredScheme?: string;
  preferredAsset?: string;
  preferredFacilitator?: string;
}

export type X402PaymentSigner = (context: {
  paymentRequired: X402PaymentRequired;
  selectedOption: X402AcceptOption | null;
  chain: HolosolChainInfo;
  payload: unknown;
  requestUrl: string;
}) => Promise<string | Record<string, unknown> | null> | string | Record<string, unknown> | null;

export interface HolosolClientOptions {
  baseUrl?: string;
  sessionToken?: string | null;
  paymentSigner?: X402PaymentSigner | null;
  paymentPreferences?: X402PaymentPreferences;
  autoPay?: boolean;
  timeoutMs?: number;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
}

export interface FtlClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export interface HolosolPluginOptions extends HolosolClientOptions {
  ftlBaseUrl?: string;
  defaultChain?: HolosolChainSlug;
  holosolClient?: HolosolClient;
  ftlClient?: FtlClient;
  ftlProviderCacheMs?: number;
  ftlProviderFeedLimit?: number;
  ftlProviderHotLimit?: number;
  config?: Record<string, string>;
}

export interface ElizaActionResult {
  success: boolean;
  text: string;
  values?: Record<string, unknown>;
  data?: unknown;
  error?: string;
}

export interface ElizaProviderResult {
  text: string;
  values: Record<string, unknown>;
  data: Record<string, unknown>;
  toString(): string;
}

export interface ElizaAction {
  name: string;
  similes: string[];
  description: string;
  examples: unknown[];
  validate(runtime: unknown, message: unknown, state?: unknown): Promise<boolean>;
  handler(
    runtime: unknown,
    message: unknown,
    state?: unknown,
    options?: Record<string, unknown>,
    callback?: (response: { text: string; action?: string; data?: unknown }) => Promise<unknown> | unknown
  ): Promise<ElizaActionResult>;
}

export interface ElizaProvider {
  name: string;
  description: string;
  dynamic?: boolean;
  get(runtime: unknown, message?: unknown, state?: unknown): Promise<ElizaProviderResult>;
}

export interface ElizaPlugin {
  name: string;
  description: string;
  config: Record<string, string>;
  init(config?: Record<string, string>, runtime?: unknown): Promise<void>;
  actions: ElizaAction[];
  providers: ElizaProvider[];
  services: Array<typeof HolosolService>;
}

export declare const HOLOSOL_DEFAULT_BASE_URL: string;
export declare const HOLOSOL_DEFAULT_FTL_URL: string;
export declare const HOLOSOL_MCP_URL: string;
export declare const HOLOSOL_MCP_ID: string;
export declare const FTL_LP_ZAP_PROGRAM_ID: string;
export declare const HOLOSOL_SERVICE_TYPE: "holosol";
export declare const X402_VERSION: 2;
export declare const HOLOSOL_CHAINS: readonly HolosolChainInfo[];
export declare const CHAIN_MAP: Readonly<Record<HolosolChainSlug, HolosolChainInfo>>;
export declare const CHAIN_ALIASES: Readonly<Record<string, HolosolChainSlug>>;
export declare const HOLOSOL_TREASURY: {
  readonly solana: {
    readonly owner: string;
    readonly usdcMint: string;
    readonly usdcAta: string;
    readonly usdtMint: string;
    readonly usdtAta: string;
    readonly usdgMint: string;
    readonly usdgAta: string;
  };
  readonly evm: {
    readonly treasury: string;
    readonly acceptedAssets: readonly string[];
  };
};

export declare function normalizeBaseUrl(url?: string, fallback?: string): string;
export declare function validateSessionToken(token: string): string;
export declare function resolveChain(input: unknown): HolosolChainInfo | null;
export declare function requireChain(input: unknown): HolosolChainInfo;
export declare function buildRpcUrl(
  chainInput: HolosolChainSlug | string | number | HolosolChainInfo,
  options?: { baseUrl?: string; sessionToken?: string | null }
): string;
export declare function buildAllSessionUrls(
  sessionToken: string,
  baseUrl?: string
): { token: string; solana: string; evm: Record<string, string> };

export declare function decodeBase64Json(raw: string | null | undefined): Record<string, unknown> | null;
export declare function encodeBase64Json(value: string | Record<string, unknown>): string;
export declare function parsePaymentRequired(
  response: Response | { headers?: unknown },
  parsedBody?: Record<string, unknown> | null
): X402PaymentRequired | null;
export declare function parsePaymentResponse(
  response: Response | { headers?: unknown }
): Record<string, unknown> | null;
export declare function extractHolosolMeta(response: Response | { headers?: unknown }): {
  creditsRemaining: number | null;
  trialRemaining: number | null;
  caller: string | null;
  discovery: string | null;
  link: string | null;
  paymentReceipt: Record<string, unknown> | null;
};
export declare function selectPaymentOption(
  paymentRequired: X402PaymentRequired | null,
  preferences?: X402PaymentPreferences
): X402AcceptOption | null;
export declare function encodePaymentSignature(paymentPayload: string | Record<string, unknown>): string;

export declare class HolosolClient {
  baseUrl: string;
  sessionToken: string | null;
  paymentSigner: X402PaymentSigner | null;
  autoPay: boolean;
  lastCreditsRemaining: number | null;
  lastTrialRemaining: number | null;
  lastPaymentReceipt: Record<string, unknown> | null;
  lastClaim: Record<string, unknown> | null;

  constructor(options?: HolosolClientOptions);
  setSessionToken(token: string | null): string | null;
  getSessionUrls(): { token: string; solana: string; evm: Record<string, string> } | null;
  getRpcUrl(chainInput: unknown, options?: { sessionToken?: string | null }): string;
  claimSession(input: {
    chain?: HolosolChainSlug | string | number;
    txHash?: string;
    txSig?: string;
    signature?: string;
  }): Promise<Record<string, unknown>>;
  rpc(
    chainInput: HolosolChainSlug | string | number,
    method: string,
    params?: unknown[],
    options?: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  rpcBatch(
    chainInput: HolosolChainSlug | string | number,
    calls: Array<{ method: string; params?: unknown[]; id?: number | string }>,
    options?: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  probeChain(chainInput: HolosolChainSlug | string | number): Promise<Record<string, unknown>>;
  getDiscovery(): Promise<Record<string, unknown>>;
  getPricing(): Promise<Record<string, unknown>>;
  getSummary(): Record<string, unknown>;
}

export declare class FtlClient {
  baseUrl: string;
  lpZapProgramId: string;
  constructor(options?: FtlClientOptions);
  getStatus(): Promise<Record<string, unknown>>;
  getVenues(): Promise<Record<string, unknown>>;
  getFeed(options?: { chain?: string; limit?: number; venue?: string }): Promise<Record<string, unknown>>;
  getHotTokens(options?: { limit?: number }): Promise<Record<string, unknown>>;
  getWalletLeaderboard(options?: { chain?: string; limit?: number }): Promise<Record<string, unknown>>;
  getComposerHealth(): Promise<Record<string, unknown>>;
  getQuote(query?: Record<string, string | number>): Promise<Record<string, unknown>>;
  planZap(body: Record<string, unknown>): Promise<Record<string, unknown>>;
  planComposerIntent(body: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export declare class HolosolService {
  static serviceType: "holosol";
  holosol: HolosolClient;
  ftl: FtlClient;
  defaultChain: string;
  constructor(runtime?: unknown, options?: HolosolPluginOptions);
  static start(runtime?: unknown, options?: HolosolPluginOptions): Promise<HolosolService>;
  stop(): Promise<void>;
}

export declare function getOrCreateHolosolService(
  runtime?: unknown,
  pluginOptions?: HolosolPluginOptions
): HolosolService;
export declare function createHolosolPlugin(options?: HolosolPluginOptions): ElizaPlugin;
export declare const holosolPlugin: ElizaPlugin;
export default holosolPlugin;
