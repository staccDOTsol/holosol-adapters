import type { HolosolChainInfo, HolosolChainSlug, HolosolEvmChainSlug } from "./chains.js";
import type { SolanaSignerKeypair } from "./solana-tx.js";

export const X402_VERSION: 2;
export const HEADER_PAYMENT_REQUIRED: "PAYMENT-REQUIRED";
export const HEADER_PAYMENT_SIGNATURE: "PAYMENT-SIGNATURE";
export const HEADER_PAYMENT_RESPONSE: "PAYMENT-RESPONSE";
export const HEADER_HOLOSOL_SESSION: "X-Holosol-Session";
export const HEADER_HOLOSOL_CREDITS_REMAINING: "X-Holosol-Credits-Remaining";
export const HEADER_HOLOSOL_TRIAL_REMAINING: "X-Holosol-Trial-Remaining";

export type HolosolFacilitatorId = "auto" | "payai" | "kobaru" | "ultravioleta";

export const HOLOSOL_FACILITATORS: Readonly<
  Record<
    "payai" | "kobaru" | "ultravioleta",
    Readonly<{
      id: "payai" | "kobaru" | "ultravioleta";
      url: string;
      feePayer: string;
      supportsMemo: boolean;
      minMicroUsdc: number;
    }>
  >
>;

export const DEFAULT_BLOCKHASH_RPCS: readonly string[];

export interface PaymentRequirements {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

export interface PaymentRequired {
  x402Version: number;
  error?: string;
  resource?: { url: string; description?: string; mimeType?: string };
  accepts: PaymentRequirements[];
  extensions?: Record<string, unknown>;
}

export interface PaymentPayload {
  x402Version: number;
  resource?: { url: string; description?: string; mimeType?: string };
  accepted: PaymentRequirements;
  payload: Record<string, unknown>;
  extensions?: Record<string, unknown>;
}

export interface HolosolQuoteSummary {
  x402Version: number;
  resourceUrl: string | null;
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
}

export interface ClaimHolosolSessionOptions {
  chain?: HolosolChainSlug | (string & {});
  txSig?: string;
  txHash?: string;
  baseUrl?: string;
  claimUrl?: string;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}

export interface ClaimHolosolSessionResult {
  token: string;
  chain: HolosolChainSlug;
  txId: string;
  sessionUrl: string;
  solanaUrl: string;
  chainUrl: string;
  evmSessionUrls: Record<HolosolEvmChainSlug, string>;
  allSessionUrls: Record<HolosolChainSlug, string>;
  credits: number | null;
  usdValue: number | null;
  asset: string | null;
  raw: Record<string, unknown> | null;
}

export interface AnchorLikeWalletWithPayer {
  publicKey?: unknown;
  payer?: { secretKey?: Uint8Array | number[] } | SolanaSignerKeypair;
}

export interface HolosolFetchOptions {
  sessionToken?: string;
  sessionUrl?: string;
  payerKeypair?: SolanaSignerKeypair;
  x402Keypair?: SolanaSignerKeypair;
  secretKey?: Uint8Array | number[];
  keypairPath?: string;
  keypairString?: string;
  wallet?: AnchorLikeWalletWithPayer;
  payHandler?: (required: PaymentRequired) => Promise<PaymentPayload>;
  facilitator?: HolosolFacilitatorId;
  asset?: "usdc" | "sol";
  simulateOnly?: boolean;
  maxPaymentUsd?: number;
  fallbackToX402?: boolean;
  recentBlockhash?: string;
  blockhashRpcUrls?: readonly string[];
  baseFetch?: typeof fetch;
  onQuote?: (quote: HolosolQuoteSummary, required: PaymentRequired) => void;
  onPaymentResponse?: (decoded: Record<string, unknown>, response: Response) => void;
  onCreditsUpdate?: (state: {
    creditsRemaining: number | null;
    trialRemaining: number | null;
    response: Response;
  }) => void;
  onSessionExhausted?: (info: { url: string; creditsRemaining: number }) => void;
}

export interface HolosolFetchFunction {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  getSessionTokenPresent(): boolean;
  setSessionToken(nextToken: string | null): void;
  clearSessionToken(): void;
  getCreditsRemaining(): number | null;
  getTrialRemaining(): number | null;
  getLastMode(): string;
  getSessionUrl(chain?: HolosolChainSlug | (string & {}), baseUrl?: string): string | null;
  hasX402Signer(): boolean;
}

export function encodeBase64Json(obj: unknown): string;
export function decodeBase64Json<T = Record<string, unknown>>(b64: string): T | null;
export function redactSecrets(input: string): string;
export function parsePaymentRequired(
  responseOrHeader: Response | string,
  fallbackBodyText?: string | null
): Promise<PaymentRequired>;
export function detectFacilitatorId(rail: PaymentRequirements): "payai" | "kobaru" | "ultravioleta" | "custom";
export function selectSolanaRail(
  required: PaymentRequired,
  opts?: { asset?: "usdc" | "sol"; facilitator?: HolosolFacilitatorId }
): {
  accepted: PaymentRequirements;
  facilitatorId: string;
  feePayer: string | null;
  includeMemo: boolean;
  amountAtomic: bigint;
  decimals: number;
  isZeroSolGas: boolean;
};
export function fetchRecentBlockhash(rpcUrls?: readonly string[], fetchFn?: typeof fetch): Promise<string>;
export function buildSolanaPaymentPayload(args: {
  required: PaymentRequired;
  payerKeypair: SolanaSignerKeypair;
  asset?: "usdc" | "sol";
  facilitator?: HolosolFacilitatorId;
  recentBlockhash?: string | null;
  blockhashRpcUrls?: readonly string[];
  fetchFn?: typeof fetch;
  maxPaymentUsd?: number;
  memoText?: string;
}): Promise<{
  paymentPayload: PaymentPayload;
  headerValue: string;
  bazaarEchoed: boolean;
  memoIncluded: boolean;
  txBase64: string;
}>;
export function summarizeQuote(
  required: PaymentRequired,
  opts?: { asset?: "usdc" | "sol"; facilitator?: HolosolFacilitatorId }
): HolosolQuoteSummary;
export function resolveKeypairOption(opts?: HolosolFetchOptions): SolanaSignerKeypair | null;
export function validateClaimTxId(chain: string, txId: string): { chain: HolosolChainInfo; txId: string };
export function claimHolosolSession(opts: ClaimHolosolSessionOptions): Promise<ClaimHolosolSessionResult>;
export function createHolosolFetch(opts?: HolosolFetchOptions): HolosolFetchFunction;
