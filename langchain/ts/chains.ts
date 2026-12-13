export type ChainFamily = "solana" | "evm";

export interface HolosolChainSpec {
  readonly slug: string;
  readonly name: string;
  readonly family: ChainFamily;
  readonly caip2: string;
  readonly chainId?: number;
  readonly chainIdHex?: string;
  readonly rpcPath: string;
  readonly freeProbeMethod: string;
  readonly uncappedMethods: readonly string[];
  readonly aliases?: readonly string[];
}

export const DEFAULT_HOLOSOL_BASE_URL = "https://holosol.xyz";
export const DEFAULT_HOLOSOL_MCP_URL = "https://holosol.xyz/mcp";
export const DEFAULT_FTL_BASE_URL = "https://ftl.holosol.xyz";

export const HOLOSOL_TREASURY = {
  solanaSol: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
  solanaUsdcAta: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
  solanaUsdtAta: "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn",
  solanaUsdgAta: "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC",
  evmAddress: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
} as const;

export const HOLOSOL_CHAINS: readonly HolosolChainSpec[] = [
  {
    slug: "solana",
    name: "Solana Mainnet",
    family: "solana",
    caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    rpcPath: "/rpc",
    freeProbeMethod: "getVersion",
    uncappedMethods: [
      "getMultipleAccounts(10k)",
      "getSignatureStatuses(10k)",
      "getSignaturesForAddress(10k)",
      "getBlocks(5M)",
      "batch(500)",
    ],
    aliases: ["sol", "mainnet-beta"],
  },
  {
    slug: "base",
    name: "Base",
    family: "evm",
    caip2: "eip155:8453",
    chainId: 8453,
    chainIdHex: "0x2105",
    rpcPath: "/evm/base",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["8453"],
  },
  {
    slug: "ethereum",
    name: "Ethereum",
    family: "evm",
    caip2: "eip155:1",
    chainId: 1,
    chainIdHex: "0x1",
    rpcPath: "/evm/ethereum",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["eth", "mainnet", "1"],
  },
  {
    slug: "arbitrum",
    name: "Arbitrum One",
    family: "evm",
    caip2: "eip155:42161",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    rpcPath: "/evm/arbitrum",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["arb", "42161"],
  },
  {
    slug: "optimism",
    name: "OP Mainnet",
    family: "evm",
    caip2: "eip155:10",
    chainId: 10,
    chainIdHex: "0xa",
    rpcPath: "/evm/optimism",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["op", "10"],
  },
  {
    slug: "polygon",
    name: "Polygon PoS",
    family: "evm",
    caip2: "eip155:137",
    chainId: 137,
    chainIdHex: "0x89",
    rpcPath: "/evm/polygon",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["matic", "pol", "137"],
  },
  {
    slug: "avalanche",
    name: "Avalanche C-Chain",
    family: "evm",
    caip2: "eip155:43114",
    chainId: 43114,
    chainIdHex: "0xa86a",
    rpcPath: "/evm/avalanche",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["avax", "43114"],
  },
  {
    slug: "bnb",
    name: "BNB Chain",
    family: "evm",
    caip2: "eip155:56",
    chainId: 56,
    chainIdHex: "0x38",
    rpcPath: "/evm/bnb",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["bsc", "56"],
  },
  {
    slug: "monad",
    name: "Monad",
    family: "evm",
    caip2: "eip155:143",
    chainId: 143,
    chainIdHex: "0x8f",
    rpcPath: "/evm/monad",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["143"],
  },
  {
    slug: "sei",
    name: "Sei EVM",
    family: "evm",
    caip2: "eip155:1329",
    chainId: 1329,
    chainIdHex: "0x531",
    rpcPath: "/evm/sei",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["1329"],
  },
  {
    slug: "xlayer",
    name: "X Layer",
    family: "evm",
    caip2: "eip155:196",
    chainId: 196,
    chainIdHex: "0xc4",
    rpcPath: "/evm/xlayer",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["196"],
  },
  {
    slug: "hyperevm",
    name: "HyperEVM",
    family: "evm",
    caip2: "eip155:999",
    chainId: 999,
    chainIdHex: "0x3e7",
    rpcPath: "/evm/hyperevm",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["999"],
  },
  {
    slug: "elysium",
    name: "Elysium",
    family: "evm",
    caip2: "eip155:99901",
    chainId: 99901,
    chainIdHex: "0x1863d",
    rpcPath: "/evm/elysium",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["99901"],
  },
  {
    slug: "robinhood",
    name: "Robinhood Chain",
    family: "evm",
    caip2: "eip155:4663",
    chainId: 4663,
    chainIdHex: "0x1237",
    rpcPath: "/evm/robinhood",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: ["eth_getLogs(500k)"],
    aliases: ["4663", "rh"],
  },
];

const CHAIN_INDEX = new Map<string, HolosolChainSpec>();
for (const chain of HOLOSOL_CHAINS) {
  CHAIN_INDEX.set(chain.slug.toLowerCase(), chain);
  CHAIN_INDEX.set(chain.caip2.toLowerCase(), chain);
  if (chain.chainIdHex) {
    CHAIN_INDEX.set(chain.chainIdHex.toLowerCase(), chain);
  }
  for (const alias of chain.aliases ?? []) {
    CHAIN_INDEX.set(alias.toLowerCase(), chain);
  }
}

export const HOLOSOL_CHAIN_SLUGS: readonly string[] = HOLOSOL_CHAINS.map((c) => c.slug);

export function resolveHolosolChain(chainInput: string | number = "solana"): HolosolChainSpec {
  const normalized = String(chainInput ?? "solana").trim().toLowerCase();
  const found = CHAIN_INDEX.get(normalized);
  if (!found) {
    throw new Error(
      `Unsupported Holosol chain "${chainInput}". Supported 14 chains: ${HOLOSOL_CHAIN_SLUGS.join(", ")}`,
    );
  }
  return found;
}

export function normalizeBaseUrl(baseUrl: string = DEFAULT_HOLOSOL_BASE_URL): string {
  return baseUrl.replace(/\/+$/, "");
}

export function validateSessionToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed || !/^[A-Za-z0-9_-]{8,128}$/.test(trimmed)) {
    throw new Error("Invalid Holosol session token format (expected 8-128 URL-safe characters).");
  }
  return trimmed;
}

export function buildHolosolRpcUrl(
  chainInput: string | number = "solana",
  opts: { baseUrl?: string; sessionToken?: string } = {},
): string {
  const chain = resolveHolosolChain(chainInput);
  const base = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_HOLOSOL_BASE_URL);
  if (opts.sessionToken) {
    const token = validateSessionToken(opts.sessionToken);
    if (chain.family === "solana") {
      return `${base}/s/${token}`;
    }
    return `${base}/s/${token}/evm/${chain.slug}`;
  }
  return `${base}${chain.rpcPath}`;
}

export function buildAllSessionUrls(
  sessionToken: string,
  baseUrl: string = DEFAULT_HOLOSOL_BASE_URL,
): Record<string, string> {
  const token = validateSessionToken(sessionToken);
  const urls: Record<string, string> = {};
  for (const chain of HOLOSOL_CHAINS) {
    urls[chain.slug] = buildHolosolRpcUrl(chain.slug, { baseUrl, sessionToken: token });
  }
  return urls;
}
