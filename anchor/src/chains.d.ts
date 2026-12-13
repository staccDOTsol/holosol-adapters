export const HOLOSOL_UPSTREAM_URL: string;
export const HOLOSOL_RPC_URL: string;
export const HOLOSOL_WS_URL: string;
export const HOLOSOL_GRPC_URL: string;
export const HOLOSOL_CLAIM_URL: string;
export const HOLOSOL_DISCOVERY_URL: string;
export const SOLANA_MAINNET_CAIP2: string;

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

export interface HolosolSolanaChainInfo {
  readonly slug: "solana";
  readonly family: "solana";
  readonly name: string;
  readonly caip2: string;
  readonly rpcPath: "/rpc";
  readonly wsUrl: string;
  readonly grpcUrl: string;
  readonly freeProbeMethod: "getVersion";
  readonly uncappedMethods: readonly string[];
}

export interface HolosolEvmChainInfo {
  readonly slug: HolosolEvmChainSlug;
  readonly family: "evm";
  readonly chainId: number;
  readonly chainIdHex: string;
  readonly caip2: string;
  readonly name: string;
  readonly rpcPath: string;
  readonly freeProbeMethod: "eth_chainId";
}

export type HolosolChainInfo = HolosolSolanaChainInfo | HolosolEvmChainInfo;

export const HOLOSOL_TREASURY: Readonly<{
  solana: Readonly<{
    owner: string;
    acceptedAssets: readonly ["SOL", "USDC", "USDT", "USDG"];
    usdcMint: string;
    usdcAta: string;
    usdtMint: string;
    usdtAta: string;
    usdgMint: string;
    usdgAta: string;
  }>;
  evm: Readonly<{
    address: string;
    acceptedAssets: readonly ["native", "USDC", "USDT", "USDG", "NOFLOWERS"];
  }>;
}>;

export const HOLOSOL_SOLANA_CHAIN: HolosolSolanaChainInfo;
export const HOLOSOL_EVM_CHAINS: Readonly<Record<HolosolEvmChainSlug, HolosolEvmChainInfo>>;
export const HOLOSOL_CHAINS: Readonly<Record<HolosolChainSlug, HolosolChainInfo>>;
export const HOLOSOL_CHAIN_SLUGS: readonly HolosolChainSlug[];

export interface ParsedHolosolSessionUrl {
  baseUrl: string;
  token: string;
  chain: HolosolChainSlug;
  family: "solana" | "evm";
  url: string;
}

export function normalizeBaseUrl(baseUrl?: string): string;
export function resolveHolosolChain(chain: string | number): HolosolChainInfo | null;
export function resolveEvmChain(chain: string | number): HolosolEvmChainInfo | null;
export function assertValidSessionToken(token: string): string;
export function getHolosolRpcUrl(chain?: HolosolChainSlug | (string & {}), baseUrl?: string): string;
export function getHolosolEvmUrl(chain: HolosolEvmChainSlug | (string & {}), baseUrl?: string): string;
export function buildHolosolSessionUrl(
  token: string,
  chain?: HolosolChainSlug | (string & {}),
  baseUrl?: string
): string;
export function buildAllSessionUrls(token: string, baseUrl?: string): Record<HolosolChainSlug, string>;
export function parseHolosolSessionUrl(urlString: string): ParsedHolosolSessionUrl | null;
