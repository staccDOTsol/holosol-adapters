export type ChainFamily = "solana" | "evm";

export type EvmChainSlug =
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

export type HolosolChainSlug = "solana" | EvmChainSlug;

export interface HolosolChainInfo {
  readonly slug: HolosolChainSlug;
  readonly name: string;
  readonly family: ChainFamily;
  readonly caip2: string;
  readonly chainId?: number;
  readonly chainIdHex?: string;
  readonly rpcPath: string;
  readonly rpcEndpoint: string;
  readonly bareMetalEndpoint?: string;
  readonly wsEndpoint?: string;
  readonly grpcEndpoint?: string;
  readonly freeProbeMethods: readonly string[];
  readonly uncappedMethods: readonly string[];
  readonly aliases: readonly string[];
}

export const HOLOSOL_BASE_URL = "https://holosol.xyz";
export const FTL_BASE_URL = "https://ftl.holosol.xyz";
export const SOLANA_USDC_ATA = "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK";
export const SOLANA_SOL_TREASURY = "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv";
export const EVM_TREASURY = "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1";
export const LP_ZAP_V4_PROGRAM_ID = "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ";

export const MAX_GMA_PUBKEYS = 10_000;
export const MAX_ETH_GET_LOGS_SPAN = 500_000;
export const GMA_SERVER_CHUNK_SIZE = 100;
export const ETH_LOGS_SERVER_CHUNK_SIZE = 5_000;

export const HOLOSOL_CHAINS: readonly HolosolChainInfo[] = [
  {
    slug: "solana",
    name: "Solana Mainnet",
    family: "solana",
    caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    rpcPath: "/rpc",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/rpc`,
    bareMetalEndpoint: "https://rpc.holosol.xyz",
    wsEndpoint: "wss://rpc.holosol.xyz/ws",
    grpcEndpoint: "https://grpc.holosol.xyz:443",
    freeProbeMethods: ["getHealth", "getVersion"],
    uncappedMethods: [
      "getMultipleAccounts(10k)",
      "getSignatureStatuses(10k)",
      "getSignaturesForAddress(10k)",
      "getBlocks(5M)",
      "batch(500)",
    ],
    aliases: ["sol", "solana-mainnet", "mainnet-beta"],
  },
  {
    slug: "base",
    name: "Base",
    family: "evm",
    caip2: "eip155:8453",
    chainId: 8453,
    chainIdHex: "0x2105",
    rpcPath: "/evm/base",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/base`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["8453", "0x2105"],
  },
  {
    slug: "ethereum",
    name: "Ethereum",
    family: "evm",
    caip2: "eip155:1",
    chainId: 1,
    chainIdHex: "0x1",
    rpcPath: "/evm/ethereum",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/ethereum`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["eth", "mainnet", "1", "0x1"],
  },
  {
    slug: "arbitrum",
    name: "Arbitrum One",
    family: "evm",
    caip2: "eip155:42161",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    rpcPath: "/evm/arbitrum",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/arbitrum`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["arb", "arb1", "arbitrum-one", "42161", "0xa4b1"],
  },
  {
    slug: "optimism",
    name: "OP Mainnet",
    family: "evm",
    caip2: "eip155:10",
    chainId: 10,
    chainIdHex: "0xa",
    rpcPath: "/evm/optimism",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/optimism`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["op", "op-mainnet", "10", "0xa"],
  },
  {
    slug: "polygon",
    name: "Polygon PoS",
    family: "evm",
    caip2: "eip155:137",
    chainId: 137,
    chainIdHex: "0x89",
    rpcPath: "/evm/polygon",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/polygon`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["matic", "pol", "137", "0x89"],
  },
  {
    slug: "avalanche",
    name: "Avalanche C-Chain",
    family: "evm",
    caip2: "eip155:43114",
    chainId: 43114,
    chainIdHex: "0xa86a",
    rpcPath: "/evm/avalanche",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/avalanche`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["avax", "avalanche-c", "43114", "0xa86a"],
  },
  {
    slug: "bnb",
    name: "BNB Chain",
    family: "evm",
    caip2: "eip155:56",
    chainId: 56,
    chainIdHex: "0x38",
    rpcPath: "/evm/bnb",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/bnb`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["bsc", "binance", "56", "0x38"],
  },
  {
    slug: "monad",
    name: "Monad",
    family: "evm",
    caip2: "eip155:143",
    chainId: 143,
    chainIdHex: "0x8f",
    rpcPath: "/evm/monad",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/monad`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["143", "0x8f"],
  },
  {
    slug: "sei",
    name: "Sei EVM",
    family: "evm",
    caip2: "eip155:1329",
    chainId: 1329,
    chainIdHex: "0x531",
    rpcPath: "/evm/sei",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/sei`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["sei-evm", "1329", "0x531"],
  },
  {
    slug: "xlayer",
    name: "X Layer",
    family: "evm",
    caip2: "eip155:196",
    chainId: 196,
    chainIdHex: "0xc4",
    rpcPath: "/evm/xlayer",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/xlayer`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["x-layer", "okx", "196", "0xc4"],
  },
  {
    slug: "hyperevm",
    name: "HyperEVM",
    family: "evm",
    caip2: "eip155:999",
    chainId: 999,
    chainIdHex: "0x3e7",
    rpcPath: "/evm/hyperevm",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/hyperevm`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["hyperliquid", "hyper", "999", "0x3e7"],
  },
  {
    slug: "elysium",
    name: "Elysium",
    family: "evm",
    caip2: "eip155:99901",
    chainId: 99901,
    chainIdHex: "0x1863d",
    rpcPath: "/evm/elysium",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/elysium`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["99901", "0x1863d"],
  },
  {
    slug: "robinhood",
    name: "Robinhood Chain",
    family: "evm",
    caip2: "eip155:4663",
    chainId: 4663,
    chainIdHex: "0x1237",
    rpcPath: "/evm/robinhood",
    rpcEndpoint: `${HOLOSOL_BASE_URL}/evm/robinhood`,
    freeProbeMethods: ["eth_chainId"],
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["4663", "0x1237", "rh"],
  },
] as const;

export const HOLOSOL_CHAIN_SLUGS: readonly HolosolChainSlug[] = HOLOSOL_CHAINS.map(
  (chain) => chain.slug,
);

export const HOLOSOL_EVM_CHAIN_SLUGS: readonly EvmChainSlug[] = HOLOSOL_CHAINS.filter(
  (chain): chain is HolosolChainInfo & { slug: EvmChainSlug } => chain.family === "evm",
).map((chain) => chain.slug);

const CHAIN_LOOKUP = new Map<string, HolosolChainInfo>();
for (const chain of HOLOSOL_CHAINS) {
  CHAIN_LOOKUP.set(chain.slug.toLowerCase(), chain);
  CHAIN_LOOKUP.set(chain.caip2.toLowerCase(), chain);
  for (const alias of chain.aliases) {
    CHAIN_LOOKUP.set(alias.toLowerCase(), chain);
  }
}

export function resolveChain(input: string | number): HolosolChainInfo {
  const key = String(input).trim().toLowerCase();
  const found = CHAIN_LOOKUP.get(key);
  if (!found) {
    throw new Error(
      `Unsupported Holosol chain "${input}". Supported chains (${HOLOSOL_CHAIN_SLUGS.length}): ${HOLOSOL_CHAIN_SLUGS.join(", ")}`,
    );
  }
  return found;
}

export function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

export function extractSessionToken(tokenOrUrl: string): string {
  const trimmed = tokenOrUrl.trim();
  if (!trimmed) {
    throw new Error("Session token or URL must be non-empty.");
  }
  const match = trimmed.match(/\/s\/([^/?#]+)/);
  if (match && match[1]) {
    return decodeURIComponent(match[1]);
  }
  return trimmed;
}

export interface RpcUrlOptions {
  baseUrl?: string;
  sessionToken?: string;
}

/**
 * Build the JSON-RPC endpoint URL for any of the 14 Holosol chains.
 * When `sessionToken` is provided, returns the Zero-SDK plain session URL:
 *   - Solana: https://holosol.xyz/s/<token>
 *   - EVM:    https://holosol.xyz/s/<token>/evm/<chain>
 * Otherwise returns the standard x402 v2 endpoint:
 *   - Solana: https://holosol.xyz/rpc
 *   - EVM:    https://holosol.xyz/evm/<chain>
 */
export function getRpcUrl(chainOrAlias: string | number, options: RpcUrlOptions = {}): string {
  const chain = resolveChain(chainOrAlias);
  const base = normalizeBaseUrl(options.baseUrl ?? HOLOSOL_BASE_URL);
  if (options.sessionToken && options.sessionToken.trim()) {
    const token = encodeURIComponent(extractSessionToken(options.sessionToken));
    return chain.family === "solana"
      ? `${base}/s/${token}`
      : `${base}/s/${token}/evm/${chain.slug}`;
  }
  return `${base}${chain.rpcPath}`;
}

export function buildAllSessionUrls(
  sessionToken: string,
  baseUrl: string = HOLOSOL_BASE_URL,
): Record<HolosolChainSlug, string> {
  const urls = {} as Record<HolosolChainSlug, string>;
  for (const chain of HOLOSOL_CHAINS) {
    urls[chain.slug] = getRpcUrl(chain.slug, { baseUrl, sessionToken });
  }
  return urls;
}

export function estimateGmaCredits(pubkeyCount: number): number {
  if (pubkeyCount <= 0) return 0;
  return 1 + Math.ceil(pubkeyCount / 10);
}

export function estimateEthGetLogsCredits(blockSpan: number): number {
  const normalizedSpan = Math.max(1, blockSpan);
  return 3 * Math.ceil(normalizedSpan / ETH_LOGS_SERVER_CHUNK_SIZE);
}
