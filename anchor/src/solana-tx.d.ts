export const SYSTEM_PROGRAM_ID: string;
export const COMPUTE_BUDGET_PROGRAM_ID: string;
export const SPL_TOKEN_PROGRAM_ID: string;
export const TOKEN_2022_PROGRAM_ID: string;
export const ASSOCIATED_TOKEN_PROGRAM_ID: string;
export const SPL_MEMO_PROGRAM_ID: string;
export const USDC_SOLANA_MINT: string;
export const USDT_SOLANA_MINT: string;
export const USDG_SOLANA_MINT: string;
export const WSOL_MINT: string;
export const HOLOSOL_DISCOVERY_MEMO: string;

export interface SolanaSignerKeypair {
  readonly publicKey: string;
  readonly publicKeyBytes: Uint8Array;
  sign(messageBytes: Uint8Array): Uint8Array;
}

export function base58Encode(bytes: Uint8Array | ArrayLike<number>): string;
export function base58Decode(str: string): Uint8Array;
export function pubkeyToBytes(
  pubkey: string | Uint8Array | { toBytes(): Uint8Array } | { toBase58(): string }
): Uint8Array;
export function isOnEd25519Curve(bytes32: Uint8Array): boolean;
export function findProgramAddress(
  seeds: readonly (Uint8Array | Buffer)[],
  programId: string | Uint8Array
): { address: string; bytes: Uint8Array; bump: number };
export function deriveAssociatedTokenAddress(
  ownerPubkey: string,
  mintPubkey?: string,
  tokenProgramId?: string
): string;
export function createKeypairFromSecretBytes(secretBytes: Uint8Array | readonly number[]): SolanaSignerKeypair;
export function loadSolanaKeypairFromString(raw: string): SolanaSignerKeypair;
export function expandHomePath(filePath: string): string;
export function loadSolanaKeypairFile(filePath: string): SolanaSignerKeypair;
export function compileV0Message(args: {
  payerKey: string | Uint8Array;
  recentBlockhash: string;
  instructions: readonly {
    programId: string;
    keys: readonly { pubkey: string; isSigner?: boolean; isWritable?: boolean }[];
    data: Uint8Array | readonly number[];
  }[];
}): {
  messageBytes: Uint8Array;
  accountKeys: string[];
  numRequiredSignatures: number;
};
export function buildSignedX402SolanaTransaction(args: {
  payerKeypair: SolanaSignerKeypair;
  feePayer?: string | null;
  payTo: string;
  amountAtomic: bigint | number | string;
  recentBlockhash: string;
  asset?: string;
  decimals?: number;
  tokenProgramId?: string;
  includeMemo?: boolean;
  memoText?: string;
  computeUnitPriceMicroLamports?: number;
}): {
  txBytes: Uint8Array;
  txBase64: string;
  payer: string;
  feePayer: string;
  includeMemo: boolean;
  numRequiredSignatures: number;
  accountKeys: string[];
};
