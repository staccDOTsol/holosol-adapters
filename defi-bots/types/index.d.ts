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
  readonly rpcPath: string;
  readonly rpcEndpoint: string;
  readonly bareMetalEndpoint?: string;
  readonly wsEndpoint?: string;
  readonly grpcEndpoint?: string;
  readonly freeProbeMethod: string;
  readonly uncappedMethods: readonly string[];
}

export interface HolosolPaymentRequirement {
  scheme: string;
  network: string;
  amount?: string;
  maxAmountRequired?: string;
  asset: string;
  payTo: string;
  extra?: {
    feePayer?: string;
    facilitator?: string;
    [key: string]: unknown;
  };
}

export type HolosolPayHandler = (
  requirement: HolosolPaymentRequirement,
  challenge: Record<string, unknown>,
  context: { chain: HolosolChainSlug; url: string },
) => Promise<string | Record<string, unknown>>;

export type HolosolTopUpHandler = (context: {
  chain: HolosolChainSlug;
  challenge: Record<string, unknown>;
  currentSessionToken: string | null;
}) => Promise<{ token?: string; sessionToken?: string } | null>;

export interface HolosolTransportOptions {
  chain?: HolosolChainSlug | number | string | { id?: number | string; slug?: string };
  baseUrl?: string;
  sessionToken?: string | null;
  payHandler?: HolosolPayHandler | null;
  topUpHandler?: HolosolTopUpHandler | null;
  facilitator?: string | null;
  network?: string | null;
  asset?: string | null;
  maxAmount?: string | number | bigint | null;
  preferZeroGas?: boolean;
  fetchImpl?: typeof fetch;
  onTelemetry?: (event: {
    status: number;
    mode: "zero-sdk-session" | "x402-v2";
    chain: HolosolChainSlug;
    creditsRemaining: number | null;
    trialRemaining: number | null;
  }) => void;
}

export interface HolosolClaimResult {
  token: string;
  chain: HolosolChainSlug;
  rpcUrl: string;
  solanaUrl: string;
  evmUrl: (evmChain: HolosolChainSlug | number | string) => string;
  credits: number;
  usdValue: number | null;
  raw: Record<string, unknown>;
}

export const HOLOSOL_BASE_URL: string;
export const HOLOSOL_SOLANA_RPC_URL: string;
export const HOLOSOL_SOLANA_BARE_METAL_URL: string;
export const HOLOSOL_SOLANA_WS_URL: string;
export const HOLOSOL_SOLANA_GRPC_URL: string;
export const HOLOSOL_CLAIM_ENDPOINT: string;
export const HOLOSOL_DISCOVERY_URL: string;
export const HOLOSOL_MCP_URL: string;
export const HOLOSOL_CHAINS: Readonly<Record<HolosolChainSlug, HolosolChainInfo>>;
export const HOLOSOL_CHAIN_LIST: readonly HolosolChainInfo[];
export const HOLOSOL_EVM_CHAINS: readonly HolosolChainInfo[];

export function resolveHolosolChain(
  input?: HolosolChainSlug | number | string | { id?: number | string; slug?: string },
): HolosolChainInfo;

export function buildHolosolRpcUrl(
  chain?: HolosolChainSlug | number | string,
  options?: { baseUrl?: string; sessionToken?: string | null },
): string;

export function claimHolosolSession(options: {
  chain?: HolosolChainSlug | number | string;
  txSig?: string;
  txHash?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<HolosolClaimResult>;

export function selectHolosolPaymentRequirement(
  accepts: HolosolPaymentRequirement[],
  options?: {
    facilitator?: string | null;
    network?: string | null;
    asset?: string | null;
    maxAmount?: string | number | bigint | null;
    preferZeroGas?: boolean;
  },
): HolosolPaymentRequirement;

export function createHolosolFetch(options?: HolosolTransportOptions): typeof fetch & {
  getState: () => {
    chain: HolosolChainSlug;
    mode: "zero-sdk-session" | "x402-v2";
    hasSessionToken: boolean;
    creditsRemaining: number | null;
    trialRemaining: number | null;
    paymentsCompleted: number;
    topUpsCompleted: number;
  };
  setSessionToken: (token: string | null) => void;
  rpcUrl: () => string;
};

export function createHolosolConnectionOptions(
  options?: HolosolTransportOptions & {
    commitment?: string;
    wsEndpoint?: string;
    confirmTransactionInitialTimeout?: number;
  },
): {
  endpoint: string;
  wsEndpoint: string;
  grpcEndpoint: string;
  connectionConfig: {
    commitment: string;
    wsEndpoint: string;
    confirmTransactionInitialTimeout: number;
    fetch: ReturnType<typeof createHolosolFetch>;
  };
  fetch: ReturnType<typeof createHolosolFetch>;
};

export function createHolosolJsonRpcClient(options?: HolosolTransportOptions): {
  chain: HolosolChainInfo;
  rpcUrl: () => string;
  getState: ReturnType<typeof createHolosolFetch>["getState"];
  setSessionToken: (token: string | null) => void;
  fetch: ReturnType<typeof createHolosolFetch>;
  request: <T = unknown>(method: string, params?: unknown[]) => Promise<T>;
  batch: (calls: Array<{ method: string; params?: unknown[] }>) => Promise<unknown[]>;
  getMultipleAccounts: (pubkeys: string[], config?: Record<string, unknown>) => Promise<any>;
  getSignatureStatuses: (signatures: string[], config?: Record<string, unknown>) => Promise<any>;
  getSignaturesForAddress: (address: string, config?: Record<string, unknown>) => Promise<any>;
  getBlocks: (startSlot: number, endSlot?: number, commitment?: string) => Promise<any>;
  ethGetLogs: (filter: Record<string, unknown>) => Promise<any>;
};

export function migrateLegacyRpcEnv(
  env?: Record<string, string | undefined>,
  options?: { chain?: HolosolChainSlug | number | string; baseUrl?: string },
): {
  chain: HolosolChainSlug;
  mode: "zero-sdk-session" | "x402-v2";
  rpcUrl: string;
  wsUrl: string | null;
  grpcUrl: string | null;
  legacyVarsDetected: string[];
  replacedLegacyProvider: boolean;
};

export const FTL_BASE_URL: string;
export const FTL_LP_ZAP_PROGRAM_ID: string;
export const FTL_COMPOSER_FEE_BPS: number;
export function isBlockhashFresh(buildResult: { expiresAtMs?: number }, nowMs?: number, minRemainingMs?: number): boolean;
export function createFtlComposerClient(options?: { baseUrl?: string; fetchImpl?: typeof fetch }): any;

export const JUPITER_V6_PROGRAM_ID: string;
export function createJupiterConnectionConfig(options?: HolosolTransportOptions & { commitment?: string }): ReturnType<typeof createHolosolConnectionOptions>;
export function computePriorityFeePercentile(entries: Array<{ prioritizationFee?: number }>, options?: { percentile?: number; minMicroLamports?: number; maxMicroLamports?: number }): number;
export function createJupiterSwapBot(options?: Record<string, unknown>): any;

export const METEORA_DLMM_PROGRAM_ID: string;
export const METEORA_DLMM_VENUE_SLUG: string;
export function createMeteoraConnectionConfig(options?: HolosolTransportOptions & { commitment?: string }): ReturnType<typeof createHolosolConnectionOptions>;
export function evaluateDlmmRebalance(input: { activeBinId: number; lowerBinId: number; upperBinId: number; triggerBufferBins?: number }): any;
export function createMeteoraDlmmKeeper(options?: Record<string, unknown>): any;

export const ORCA_WHIRLPOOL_PROGRAM_ID: string;
export const ORCA_VENUE_SLUG: string;
export function alignTickToSpacing(tickIndex: number, tickSpacing: number): number;
export function createOrcaRpcConfig(options?: HolosolTransportOptions & { commitment?: string }): any;
export function evaluateWhirlpoolPosition(input: { currentTickIndex: number; tickLowerIndex: number; tickUpperIndex: number; tickSpacing: number; rebalanceEdgePct?: number }): any;
export function createOrcaWhirlpoolBot(options?: Record<string, unknown>): any;
