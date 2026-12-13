import type { WrittenAnchorTomlResult } from "./anchor-toml.js";
import type { HolosolChainSlug, HolosolEvmChainInfo, HolosolEvmChainSlug } from "./chains.js";
import type { SolanaSignerKeypair } from "./solana-tx.js";
import type {
  ClaimHolosolSessionOptions,
  ClaimHolosolSessionResult,
  HolosolFetchFunction,
  HolosolFetchOptions,
} from "./x402.js";

export type SolanaCommitment = "processed" | "confirmed" | "finalized";

export interface AnchorConfirmOptions {
  commitment?: SolanaCommitment;
  preflightCommitment?: SolanaCommitment;
  skipPreflight?: boolean;
  maxRetries?: number;
}

export interface PublicKeyLike {
  toBase58(): string;
  toString(): string;
  toBytes(): Uint8Array;
  toBuffer(): Buffer;
  toJSON(): string;
  equals(other: unknown): boolean;
}

export interface AnchorWalletLike {
  publicKey: PublicKeyLike | { toBase58(): string };
  payer?: { secretKey?: Uint8Array | number[] } | SolanaSignerKeypair;
  signTransaction<T>(tx: T): Promise<T>;
  signAllTransactions<T>(txs: T[]): Promise<T[]>;
}

export interface HolosolConnectionConfig {
  commitment: SolanaCommitment;
  fetch: HolosolFetchFunction;
  wsEndpoint?: string;
  httpHeaders?: Record<string, string>;
  confirmTransactionInitialTimeout?: number;
}

export declare class HolosolSolanaConnection {
  rpcEndpoint: string;
  commitment: SolanaCommitment;
  wsEndpoint: string;
  httpHeaders: Record<string, string>;
  constructor(endpoint: string, config?: SolanaCommitment | HolosolConnectionConfig);
  rpcRequest<T = unknown>(method: string, params?: unknown[]): Promise<T>;
  getHealth(): Promise<string>;
  getVersion(): Promise<Record<string, unknown>>;
  getSlot(commitment?: SolanaCommitment): Promise<number>;
  getBlockHeight(commitment?: SolanaCommitment): Promise<number>;
  getBalance(pubkey: string | PublicKeyLike, commitment?: SolanaCommitment): Promise<number>;
  getLatestBlockhash(commitment?: SolanaCommitment): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
  getAccountInfo(pubkey: string | PublicKeyLike, commitment?: SolanaCommitment): Promise<Record<string, unknown> | null>;
  getMultipleAccountsInfo(
    pubkeys: readonly (string | PublicKeyLike)[],
    commitment?: SolanaCommitment
  ): Promise<(Record<string, unknown> | null)[]>;
  getSignatureStatuses(
    signatures: readonly string[],
    config?: { searchTransactionHistory?: boolean }
  ): Promise<Record<string, unknown>>;
  sendRawTransaction(rawTransaction: Uint8Array | Buffer, opts?: AnchorConfirmOptions): Promise<string>;
  confirmTransaction(
    strategy: string | { signature: string },
    commitment?: SolanaCommitment
  ): Promise<{ context: { slot: number }; value: { err: unknown; confirmationStatus: string } }>;
  simulateTransaction(tx: unknown, config?: { commitment?: SolanaCommitment; sigVerify?: boolean }): Promise<unknown>;
}

export interface HolosolProviderExtension {
  mode: "zero-sdk-session" | "x402-v2";
  source: string;
  endpoint: string;
  safeEndpoint: string;
  fetch: HolosolFetchFunction;
  getSessionTokenPresent(): boolean;
  getCreditsRemaining(): number | null;
  getTrialRemaining(): number | null;
  getLastMode(): string;
  hasX402Signer(): boolean;
  getRpcUrl(chain?: HolosolChainSlug | (string & {})): string;
  createEvmRpcClient(chain: HolosolEvmChainSlug | (string & {})): {
    chain: HolosolEvmChainInfo;
    getUrl(): string;
    request<T = unknown>(method: string, params?: unknown[]): Promise<T>;
  };
  claimSession(opts: Omit<ClaimHolosolSessionOptions, "baseUrl" | "fetchFn">): Promise<ClaimHolosolSessionResult>;
}

export interface HolosolAnchorProvider<
  TConnection = HolosolSolanaConnection,
  TWallet = AnchorWalletLike | null
> {
  connection: TConnection;
  wallet: TWallet;
  readonly publicKey: PublicKeyLike | { toBase58(): string } | null;
  opts: AnchorConfirmOptions;
  sendAndConfirm(tx: unknown, signers?: unknown[], opts?: AnchorConfirmOptions): Promise<string>;
  sendAll(txWithSigners: readonly { tx: unknown; signers?: unknown[] }[], opts?: AnchorConfirmOptions): Promise<string[]>;
  simulate(tx: unknown, signers?: unknown[], commitment?: SolanaCommitment): Promise<unknown>;
  holosol: HolosolProviderExtension;
}

export interface CreateHolosolAnchorProviderOptions<
  TConnection = HolosolSolanaConnection,
  TProvider = HolosolAnchorProvider<TConnection>
> extends HolosolFetchOptions {
  baseUrl?: string;
  rpcUrl?: string;
  endpoint?: string;
  wsEndpoint?: string;
  httpHeaders?: Record<string, string>;
  commitment?: SolanaCommitment;
  preflightCommitment?: SolanaCommitment;
  skipPreflight?: boolean;
  confirmOptions?: AnchorConfirmOptions;
  confirmTransactionInitialTimeout?: number;
  wallet?: AnchorWalletLike;
  connection?: TConnection;
  ConnectionClass?: new (endpoint: string, config?: unknown) => TConnection;
  AnchorProviderClass?: new (connection: TConnection, wallet: unknown, opts?: AnchorConfirmOptions) => TProvider;
  anchorTomlPath?: string | null;
  cwd?: string;
  env?: Record<string, string | undefined>;
  useEnv?: boolean;
  loadWalletFromEnv?: boolean;
  autoImportAnchor?: boolean;
}

export const DEFAULT_ANCHOR_CONFIRM_OPTIONS: Readonly<Required<Pick<AnchorConfirmOptions, "commitment" | "preflightCommitment" | "skipPreflight">>>;

export function createPublicKeyLike(pubkey: string | Uint8Array | { toBase58(): string }): PublicKeyLike;
export function createAnchorWalletFromKeypair(keypair: SolanaSignerKeypair): AnchorWalletLike;
export function createHolosolConnectionConfig(
  opts?: HolosolFetchOptions & {
    commitment?: SolanaCommitment;
    wsEndpoint?: string;
    httpHeaders?: Record<string, string>;
    confirmTransactionInitialTimeout?: number;
    fetch?: HolosolFetchFunction;
  }
): HolosolConnectionConfig;

export function createHolosolAnchorProvider<
  TConnection = HolosolSolanaConnection,
  TProvider = HolosolAnchorProvider<TConnection>
>(
  opts?: CreateHolosolAnchorProviderOptions<TConnection, TProvider>
): TProvider & { holosol: HolosolProviderExtension };

export function createHolosolAnchorProviderAsync<
  TConnection = HolosolSolanaConnection,
  TProvider = HolosolAnchorProvider<TConnection>
>(
  opts?: CreateHolosolAnchorProviderOptions<TConnection, TProvider>
): Promise<TProvider & { holosol: HolosolProviderExtension }>;

export function createHolosolAnchorProviderFromToml<
  TConnection = HolosolSolanaConnection,
  TProvider = HolosolAnchorProvider<TConnection>
>(
  anchorTomlPath?: string,
  opts?: CreateHolosolAnchorProviderOptions<TConnection, TProvider>
): TProvider & { holosol: HolosolProviderExtension };

export function claimAndCreateHolosolAnchorProvider<
  TConnection = HolosolSolanaConnection,
  TProvider = HolosolAnchorProvider<TConnection>
>(
  opts: {
    chain?: HolosolChainSlug | (string & {});
    txSig?: string;
    txHash?: string;
    writeAnchorTomlPath?: string | null;
    tomlWallet?: string;
  } & CreateHolosolAnchorProviderOptions<TConnection, TProvider>
): Promise<{
  provider: TProvider & { holosol: HolosolProviderExtension };
  claim: ClaimHolosolSessionResult;
  toml: WrittenAnchorTomlResult | null;
}>;
