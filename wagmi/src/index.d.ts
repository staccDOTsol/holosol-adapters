export type HolosolEvmChainSlug =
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

export type HolosolChainSlug = "solana" | HolosolEvmChainSlug;

export interface HolosolNativeCurrency {
  readonly name: string;
  readonly symbol: string;
  readonly decimals: number;
}

export interface HolosolEvmChainInfo {
  readonly slug: HolosolEvmChainSlug;
  readonly id: number;
  readonly chainId: number;
  readonly chainIdHex: `0x${string}`;
  readonly caip2: `eip155:${number}`;
  readonly name: string;
  readonly family: "evm";
  readonly rpcPath: `/evm/${HolosolEvmChainSlug}`;
  readonly nativeCurrency: HolosolNativeCurrency;
}

export interface HolosolSolanaChainInfo {
  readonly slug: "solana";
  readonly name: string;
  readonly family: "solana";
  readonly caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
  readonly rpcPath: "/rpc";
  readonly freeProbeMethod: "getVersion";
  readonly nativeCurrency: HolosolNativeCurrency;
}

export interface HolosolViemChain {
  readonly id: number;
  readonly name: string;
  readonly nativeCurrency: HolosolNativeCurrency;
  readonly rpcUrls: {
    readonly default: { readonly http: readonly [string] };
    readonly public: { readonly http: readonly [string] };
  };
  readonly holosol: {
    readonly slug: HolosolEvmChainSlug;
    readonly caip2: `eip155:${number}`;
    readonly chainIdHex: `0x${string}`;
    readonly maxGetLogsRange: number;
  };
}

export type HolosolChainInput =
  | HolosolEvmChainSlug
  | number
  | string
  | { id?: number | string; chainId?: number | string; slug?: string; caip2?: string };

export interface X402PaymentRail {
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
  error?: string;
  resource?: Record<string, unknown>;
  accepts: X402PaymentRail[];
  extensions?: Record<string, unknown>;
  agentGuide?: Record<string, unknown>;
}

export interface X402PaymentPayload {
  x402Version: number;
  resource?: Record<string, unknown>;
  accepted: X402PaymentRail;
  payload: Record<string, unknown>;
  extensions?: Record<string, unknown>;
}

export interface HolosolSignerContext {
  rail: X402PaymentRail;
  request: unknown;
  url: string;
  chain: HolosolEvmChainInfo | null;
}

export interface ViemLikeWalletClient {
  account?: `0x${string}` | { address: `0x${string}` };
  address?: `0x${string}`;
  signTypedData: (args: Record<string, unknown>) => Promise<`0x${string}`>;
}

export type HolosolSigner =
  | ((required: X402PaymentRequired, ctx: HolosolSignerContext) => Promise<X402PaymentPayload | Record<string, unknown> | string> | X402PaymentPayload | Record<string, unknown> | string)
  | ViemLikeWalletClient
  | { signPayment: (required: X402PaymentRequired, ctx: HolosolSignerContext) => Promise<X402PaymentPayload | Record<string, unknown> | string> }
  | { signX402: (required: X402PaymentRequired, ctx: HolosolSignerContext) => Promise<X402PaymentPayload | Record<string, unknown> | string> };

export interface HolosolResponseMeta {
  sessionToken: string | null;
  paymentResponse: Record<string, unknown> | null;
  trialRemaining: number | null;
  creditsRemaining: number | null;
  creditsCharged: number | null;
  feeUsd: number | null;
  autoChunks: number | null;
}

export interface ClaimHolosolSessionOptions {
  chain: HolosolChainInput;
  txHash?: string | null;
  txSig?: string | null;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}

export interface ClaimHolosolSessionResult {
  sessionToken: string;
  chain: HolosolEvmChainInfo | HolosolSolanaChainInfo;
  solanaUrl: string;
  evmUrls: Readonly<Record<HolosolEvmChainSlug, string>>;
  getUrl: (targetChain?: HolosolChainInput) => string;
  credits: number | null;
  usdValue: number | null;
  raw: Record<string, unknown> | null;
}

export interface HolosolTransportOptions {
  chain?: HolosolChainInput;
  sessionToken?: string | null;
  signer?: HolosolSigner | null;
  claim?: Omit<ClaimHolosolSessionOptions, "baseUrl" | "fetchFn">;
  baseUrl?: string;
  sessionMode?: "url" | "header";
  network?: string | null;
  scheme?: string;
  asset?: string | null;
  facilitator?: string | null;
  preferEvm?: boolean;
  maxPaymentUsd?: number;
  simulateOnly?: boolean;
  timeout?: number;
  retryCount?: number;
  retryDelay?: number;
  batch?: boolean | { batchSize?: number; wait?: number };
  key?: string;
  name?: string;
  fetchFn?: typeof fetch;
  fetchOptions?: RequestInit;
  onQuote?: (quote: { rail: X402PaymentRail; required: X402PaymentRequired; estimatedUsd: number | null }) => void;
  onPaymentSettled?: (receipt: Record<string, unknown>, meta: HolosolResponseMeta, response: Response) => void;
  onResponseMeta?: (meta: HolosolResponseMeta, response: Response) => void;
  onTrialRemaining?: (remaining: number, response: Response) => void;
  onCreditsRemaining?: (remaining: number, response: Response) => void;
  onSessionClaimed?: (claimed: ClaimHolosolSessionResult) => void;
}

export interface HolosolTransportInstance {
  config: {
    key: string;
    name: string;
    request: (args: { method: string; params?: unknown[] }, reqOpts?: { retryCount?: number; timeout?: number; signal?: AbortSignal; skipBatch?: boolean }) => Promise<unknown>;
    retryCount: number;
    retryDelay: number;
    timeout: number;
    type: "holosol";
  };
  request: (args: { method: string; params?: unknown[] }, reqOpts?: { retryCount?: number; timeout?: number; signal?: AbortSignal; skipBatch?: boolean }) => Promise<unknown>;
  value: {
    readonly url: string;
    readonly chain: HolosolEvmChainInfo;
    readonly fetchFn: ReturnType<typeof createHolosolFetch>;
    getSessionToken: () => string | null;
    setSessionToken: (token: string | null) => void;
    getLastMeta: () => HolosolResponseMeta;
    claimSession: (claimOpts: Omit<ClaimHolosolSessionOptions, "baseUrl" | "fetchFn">) => Promise<ClaimHolosolSessionResult>;
  };
}

export type HolosolTransportFactory = (params?: {
  chain?: HolosolChainInput;
  pollingInterval?: number;
  retryCount?: number;
  timeout?: number;
}) => HolosolTransportInstance;

export declare const HOLOSOL_BASE_URL: "https://holosol.xyz";
export declare const X402_VERSION: 2;
export declare const HEADER_PAYMENT_REQUIRED: "PAYMENT-REQUIRED";
export declare const HEADER_PAYMENT_SIGNATURE: "PAYMENT-SIGNATURE";
export declare const HEADER_PAYMENT_RESPONSE: "PAYMENT-RESPONSE";
export declare const HEADER_HOLOSOL_SESSION: "X-Holosol-Session";
export declare const HEADER_TRIAL_REMAINING: "X-Holosol-Trial-Remaining";
export declare const HEADER_CREDITS_REMAINING: "X-Holosol-Credits-Remaining";
export declare const HEADER_CREDITS_CHARGED: "X-Holosol-Credits-Charged";
export declare const HEADER_FEE_USD: "X-Holosol-Fee-Usd";
export declare const HEADER_AUTO_CHUNKS: "X-Holosol-Auto-Chunks";
export declare const MAX_HOLOSOL_BATCH_SIZE: 500;

export declare const HOLOSOL_SOLANA_CHAIN: HolosolSolanaChainInfo;
export declare const HOLOSOL_EVM_CHAINS: Readonly<Record<HolosolEvmChainSlug, HolosolEvmChainInfo>>;
export declare const HOLOSOL_ALL_CHAINS: Readonly<Record<HolosolChainSlug, HolosolEvmChainInfo | HolosolSolanaChainInfo>>;

export declare const HOLOSOL_TREASURY: Readonly<{
  evm: `0x${string}`;
  solana: string;
  solanaUsdcAta: string;
  solanaUsdtAta: string;
  solanaUsdgAta: string;
}>;

export declare const holosolEthereum: HolosolViemChain;
export declare const holosolBase: HolosolViemChain;
export declare const holosolArbitrum: HolosolViemChain;
export declare const holosolOptimism: HolosolViemChain;
export declare const holosolPolygon: HolosolViemChain;
export declare const holosolAvalanche: HolosolViemChain;
export declare const holosolBnb: HolosolViemChain;
export declare const holosolMonad: HolosolViemChain;
export declare const holosolSei: HolosolViemChain;
export declare const holosolXlayer: HolosolViemChain;
export declare const holosolHyperEvm: HolosolViemChain;
export declare const holosolElysium: HolosolViemChain;
export declare const holosolRobinhood: HolosolViemChain;

export declare const robinhoodChain: HolosolViemChain;
export declare const elysiumChain: HolosolViemChain;
export declare const hyperEvmChain: HolosolViemChain;
export declare const monadChain: HolosolViemChain;

export declare const holosolChains: readonly HolosolViemChain[];
export declare const holosolChainsBySlug: Readonly<Record<HolosolEvmChainSlug, HolosolViemChain>>;
export declare const holosolChainsById: Readonly<Record<number, HolosolViemChain>>;

export declare class HolosolRpcError extends Error {
  code: number;
  status: number | null;
  data: unknown;
  details: string;
}

export declare class HolosolPaymentRequiredError extends HolosolRpcError {
  paymentRequired: X402PaymentRequired | null;
  rail: X402PaymentRail | null;
  claimUrl: string;
}

export declare function resolveEvmChain(chain: HolosolChainInput): HolosolEvmChainInfo | null;
export declare function resolveChain(chain: HolosolChainInput): HolosolEvmChainInfo | HolosolSolanaChainInfo | null;
export declare function validateSessionToken(sessionToken: string): string;
export declare function normalizeBaseUrl(baseUrl?: string): string;
export declare function getHolosolRpcUrl(opts: { chain: HolosolChainInput; sessionToken?: string | null; baseUrl?: string }): string;
export declare function getHolosolEvmUrl(chain: HolosolChainInput, opts?: { sessionToken?: string | null; baseUrl?: string }): string;
export declare function defineHolosolChain(chain: HolosolChainInput, opts?: { sessionToken?: string | null; baseUrl?: string }): HolosolViemChain;

export declare function encodeBase64Json(obj: unknown): string;
export declare function decodeBase64Json<T = Record<string, unknown>>(input: string): T | null;
export declare function redactSecrets(input: unknown): string;
export declare function parsePaymentRequired(responseOrHeader: Response | string, fallbackBodyText?: string | null): Promise<X402PaymentRequired>;
export declare function estimateRailUsd(rail: X402PaymentRail): number | null;
export declare function selectX402Rail(required: X402PaymentRequired, opts?: {
  chain?: HolosolChainInput | null;
  network?: string | null;
  scheme?: string;
  asset?: string | null;
  facilitator?: string | null;
  preferEvm?: boolean;
}): X402PaymentRail;
export declare function buildEip3009TypedData(rail: X402PaymentRail, fromAddress: `0x${string}`, opts?: { nowSec?: number; nonce?: `0x${string}` | null }): {
  typedData: Record<string, unknown>;
  authorization: {
    from: `0x${string}`;
    to: string;
    value: string;
    validAfter: string;
    validBefore: string;
    nonce: string;
  };
};
export declare function signEvmExactPayment(walletClient: ViemLikeWalletClient, required: X402PaymentRequired, rail: X402PaymentRail, opts?: { nowSec?: number; nonce?: `0x${string}` }): Promise<X402PaymentPayload>;
export declare function resolvePaymentSignature(opts: {
  signer: HolosolSigner;
  required: X402PaymentRequired;
  rail: X402PaymentRail;
  request?: unknown;
  url?: string;
  chain?: HolosolEvmChainInfo | null;
  maxPaymentUsd?: number;
}): Promise<{ headerValue: string; paymentPayload: X402PaymentPayload | null; rail: X402PaymentRail }>;
export declare function extractResponseMeta(response: Response): HolosolResponseMeta;
export declare function claimHolosolSession(opts: ClaimHolosolSessionOptions): Promise<ClaimHolosolSessionResult>;

export declare function createHolosolFetch(opts?: HolosolTransportOptions): ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) & {
  getSessionToken: () => string | null;
  setSessionToken: (token: string | null) => void;
  getLastMeta: () => HolosolResponseMeta;
};

export declare function holosolTransport(options?: HolosolTransportOptions): HolosolTransportFactory;
export declare function holosolTransport(chain: HolosolChainInput, options?: Omit<HolosolTransportOptions, "chain">): HolosolTransportFactory;

export declare function createHolosolTransports(options?: HolosolTransportOptions & { chains?: readonly HolosolChainInput[] }): Record<number, HolosolTransportFactory>;
