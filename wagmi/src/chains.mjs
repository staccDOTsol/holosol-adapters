/**
 * Holosol SuperRPC chain registry and Wagmi/viem Chain definitions.
 * Covers all 13 Holosol EVM chains (including Robinhood 4663) plus Solana Mainnet metadata for /x402/claim.
 */

export const HOLOSOL_BASE_URL = "https://holosol.xyz";

export const HOLOSOL_SOLANA_CHAIN = Object.freeze({
  slug: "solana",
  name: "Solana Mainnet",
  family: "solana",
  caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  rpcPath: "/rpc",
  freeProbeMethod: "getVersion",
  nativeCurrency: Object.freeze({ name: "Solana", symbol: "SOL", decimals: 9 }),
});

export const HOLOSOL_EVM_CHAINS = Object.freeze({
  ethereum: Object.freeze({
    slug: "ethereum",
    id: 1,
    chainId: 1,
    chainIdHex: "0x1",
    caip2: "eip155:1",
    name: "Ethereum",
    family: "evm",
    rpcPath: "/evm/ethereum",
    nativeCurrency: Object.freeze({ name: "Ether", symbol: "ETH", decimals: 18 }),
  }),
  base: Object.freeze({
    slug: "base",
    id: 8453,
    chainId: 8453,
    chainIdHex: "0x2105",
    caip2: "eip155:8453",
    name: "Base",
    family: "evm",
    rpcPath: "/evm/base",
    nativeCurrency: Object.freeze({ name: "Ether", symbol: "ETH", decimals: 18 }),
  }),
  arbitrum: Object.freeze({
    slug: "arbitrum",
    id: 42161,
    chainId: 42161,
    chainIdHex: "0xa4b1",
    caip2: "eip155:42161",
    name: "Arbitrum One",
    family: "evm",
    rpcPath: "/evm/arbitrum",
    nativeCurrency: Object.freeze({ name: "Ether", symbol: "ETH", decimals: 18 }),
  }),
  optimism: Object.freeze({
    slug: "optimism",
    id: 10,
    chainId: 10,
    chainIdHex: "0xa",
    caip2: "eip155:10",
    name: "OP Mainnet",
    family: "evm",
    rpcPath: "/evm/optimism",
    nativeCurrency: Object.freeze({ name: "Ether", symbol: "ETH", decimals: 18 }),
  }),
  polygon: Object.freeze({
    slug: "polygon",
    id: 137,
    chainId: 137,
    chainIdHex: "0x89",
    caip2: "eip155:137",
    name: "Polygon PoS",
    family: "evm",
    rpcPath: "/evm/polygon",
    nativeCurrency: Object.freeze({ name: "POL", symbol: "POL", decimals: 18 }),
  }),
  avalanche: Object.freeze({
    slug: "avalanche",
    id: 43114,
    chainId: 43114,
    chainIdHex: "0xa86a",
    caip2: "eip155:43114",
    name: "Avalanche C-Chain",
    family: "evm",
    rpcPath: "/evm/avalanche",
    nativeCurrency: Object.freeze({ name: "Avalanche", symbol: "AVAX", decimals: 18 }),
  }),
  bnb: Object.freeze({
    slug: "bnb",
    id: 56,
    chainId: 56,
    chainIdHex: "0x38",
    caip2: "eip155:56",
    name: "BNB Chain",
    family: "evm",
    rpcPath: "/evm/bnb",
    nativeCurrency: Object.freeze({ name: "BNB", symbol: "BNB", decimals: 18 }),
  }),
  monad: Object.freeze({
    slug: "monad",
    id: 143,
    chainId: 143,
    chainIdHex: "0x8f",
    caip2: "eip155:143",
    name: "Monad",
    family: "evm",
    rpcPath: "/evm/monad",
    nativeCurrency: Object.freeze({ name: "Monad", symbol: "MON", decimals: 18 }),
  }),
  sei: Object.freeze({
    slug: "sei",
    id: 1329,
    chainId: 1329,
    chainIdHex: "0x531",
    caip2: "eip155:1329",
    name: "Sei EVM",
    family: "evm",
    rpcPath: "/evm/sei",
    nativeCurrency: Object.freeze({ name: "Sei", symbol: "SEI", decimals: 18 }),
  }),
  xlayer: Object.freeze({
    slug: "xlayer",
    id: 196,
    chainId: 196,
    chainIdHex: "0xc4",
    caip2: "eip155:196",
    name: "X Layer",
    family: "evm",
    rpcPath: "/evm/xlayer",
    nativeCurrency: Object.freeze({ name: "OKB", symbol: "OKB", decimals: 18 }),
  }),
  hyperevm: Object.freeze({
    slug: "hyperevm",
    id: 999,
    chainId: 999,
    chainIdHex: "0x3e7",
    caip2: "eip155:999",
    name: "HyperEVM",
    family: "evm",
    rpcPath: "/evm/hyperevm",
    nativeCurrency: Object.freeze({ name: "HYPE", symbol: "HYPE", decimals: 18 }),
  }),
  elysium: Object.freeze({
    slug: "elysium",
    id: 99901,
    chainId: 99901,
    chainIdHex: "0x1863d",
    caip2: "eip155:99901",
    name: "Elysium",
    family: "evm",
    rpcPath: "/evm/elysium",
    nativeCurrency: Object.freeze({ name: "Elysium", symbol: "ELS", decimals: 18 }),
  }),
  robinhood: Object.freeze({
    slug: "robinhood",
    id: 4663,
    chainId: 4663,
    chainIdHex: "0x1237",
    caip2: "eip155:4663",
    name: "Robinhood Chain",
    family: "evm",
    rpcPath: "/evm/robinhood",
    nativeCurrency: Object.freeze({ name: "Ether", symbol: "ETH", decimals: 18 }),
  }),
});

export const HOLOSOL_ALL_CHAINS = Object.freeze({
  solana: HOLOSOL_SOLANA_CHAIN,
  ...HOLOSOL_EVM_CHAINS,
});

const EVM_ALIASES = Object.freeze({
  "1": "ethereum",
  "0x1": "ethereum",
  "eip155:1": "ethereum",
  eth: "ethereum",
  mainnet: "ethereum",
  "8453": "base",
  "0x2105": "base",
  "eip155:8453": "base",
  "42161": "arbitrum",
  "0xa4b1": "arbitrum",
  "eip155:42161": "arbitrum",
  arb: "arbitrum",
  "arbitrum-one": "arbitrum",
  "10": "optimism",
  "0xa": "optimism",
  "eip155:10": "optimism",
  op: "optimism",
  "op-mainnet": "optimism",
  "137": "polygon",
  "0x89": "polygon",
  "eip155:137": "polygon",
  matic: "polygon",
  pol: "polygon",
  "43114": "avalanche",
  "0xa86a": "avalanche",
  "eip155:43114": "avalanche",
  avax: "avalanche",
  "56": "bnb",
  "0x38": "bnb",
  "eip155:56": "bnb",
  bsc: "bnb",
  "143": "monad",
  "0x8f": "monad",
  "eip155:143": "monad",
  "1329": "sei",
  "0x531": "sei",
  "eip155:1329": "sei",
  "196": "xlayer",
  "0xc4": "xlayer",
  "eip155:196": "xlayer",
  "x-layer": "xlayer",
  "999": "hyperevm",
  "0x3e7": "hyperevm",
  "eip155:999": "hyperevm",
  hyper: "hyperevm",
  "99901": "elysium",
  "0x1863d": "elysium",
  "eip155:99901": "elysium",
  "4663": "robinhood",
  "0x1237": "robinhood",
  "eip155:4663": "robinhood",
  rh: "robinhood",
  "robinhood-chain": "robinhood",
});

const SOLANA_ALIASES = new Set([
  "solana",
  "sol",
  "solana-mainnet",
  "solana:5eykt4usfv8p8njdtropy1vzqkqzkvdp",
  "solana:5eykt4usfv8p8njdtrepy1vzqkqzkvdp",
]);

/**
 * Resolve any Holosol EVM chain from slug, alias, numeric chainId, hex chainId, CAIP-2 string,
 * or Wagmi/viem Chain object ({ id }).
 */
export function resolveEvmChain(chain) {
  if (chain === null || chain === undefined) return null;
  if (typeof chain === "object") {
    if (typeof chain.slug === "string") {
      const bySlug = resolveEvmChain(chain.slug);
      if (bySlug) return bySlug;
    }
    if (typeof chain.id === "number" || typeof chain.id === "string") {
      const byId = resolveEvmChain(chain.id);
      if (byId) return byId;
    }
    if (typeof chain.chainId === "number" || typeof chain.chainId === "string") {
      const byChainId = resolveEvmChain(chain.chainId);
      if (byChainId) return byChainId;
    }
    if (typeof chain.caip2 === "string") {
      const byCaip2 = resolveEvmChain(chain.caip2);
      if (byCaip2) return byCaip2;
    }
    return null;
  }

  const raw = String(chain).trim().toLowerCase();
  if (!raw) return null;
  if (raw in HOLOSOL_EVM_CHAINS) return HOLOSOL_EVM_CHAINS[raw];
  const alias = EVM_ALIASES[raw];
  if (alias) return HOLOSOL_EVM_CHAINS[alias];

  // Normalize padded hex strings such as 0x001237 -> 4663
  if (/^0x[0-9a-f]+$/.test(raw)) {
    const num = Number.parseInt(raw, 16);
    const byNum = EVM_ALIASES[String(num)];
    if (byNum) return HOLOSOL_EVM_CHAINS[byNum];
  }
  return null;
}

/**
 * Resolve any of the 14 Holosol chains (Solana + 13 EVM chains).
 */
export function resolveChain(chain) {
  if (chain === null || chain === undefined) return null;
  if (typeof chain === "string") {
    const raw = chain.trim().toLowerCase();
    if (SOLANA_ALIASES.has(raw)) return HOLOSOL_SOLANA_CHAIN;
  } else if (typeof chain === "object" && chain.slug === "solana") {
    return HOLOSOL_SOLANA_CHAIN;
  }
  return resolveEvmChain(chain);
}

/**
 * Validate a Holosol Zero-SDK session token to prevent path traversal or query injection.
 */
export function validateSessionToken(sessionToken) {
  if (typeof sessionToken !== "string") {
    throw new Error("Holosol sessionToken must be a non-empty string");
  }
  const trimmed = sessionToken.trim();
  if (!trimmed || trimmed.length > 256 || !/^[A-Za-z0-9._-]+$/.test(trimmed) || trimmed.includes("..")) {
    throw new Error("Invalid Holosol sessionToken format");
  }
  return trimmed;
}

/**
 * Normalize a base URL (defaults to https://holosol.xyz).
 */
export function normalizeBaseUrl(baseUrl = HOLOSOL_BASE_URL) {
  const value = String(baseUrl || HOLOSOL_BASE_URL).trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/i.test(value)) {
    throw new Error(`Invalid Holosol baseUrl '${baseUrl}'`);
  }
  return value;
}

/**
 * Build the Holosol RPC URL for any of the 14 chains (Solana or 13 EVM chains),
 * supporting both standard x402 v2 URLs and Zero-SDK /s/<token> plain URLs.
 */
export function getHolosolRpcUrl({ chain, sessionToken = null, baseUrl = HOLOSOL_BASE_URL } = {}) {
  const resolved = resolveChain(chain);
  if (!resolved) {
    const supported = Object.keys(HOLOSOL_ALL_CHAINS).join(", ");
    throw new Error(`Unknown Holosol chain '${String(chain)}'. Supported: ${supported}`);
  }
  const origin = normalizeBaseUrl(baseUrl);
  if (sessionToken) {
    const tok = validateSessionToken(sessionToken);
    if (resolved.family === "solana") {
      return `${origin}/s/${tok}`;
    }
    return `${origin}/s/${tok}/evm/${resolved.slug}`;
  }
  return `${origin}${resolved.rpcPath}`;
}

/**
 * Build the Holosol EVM RPC URL for any of the 13 EVM chains.
 */
export function getHolosolEvmUrl(chain, { sessionToken = null, baseUrl = HOLOSOL_BASE_URL } = {}) {
  const resolved = resolveEvmChain(chain);
  if (!resolved) {
    const supported = Object.keys(HOLOSOL_EVM_CHAINS).join(", ");
    throw new Error(`Unknown Holosol EVM chain '${String(chain)}'. Supported: ${supported}`);
  }
  return getHolosolRpcUrl({ chain: resolved, sessionToken, baseUrl });
}

/**
 * Build a viem/Wagmi-compatible Chain object pointing at Holosol SuperRPC.
 */
export function defineHolosolChain(chain, { sessionToken = null, baseUrl = HOLOSOL_BASE_URL } = {}) {
  const resolved = resolveEvmChain(chain);
  if (!resolved) {
    throw new Error(`Unknown Holosol EVM chain '${String(chain)}'`);
  }
  const url = getHolosolEvmUrl(resolved, { sessionToken, baseUrl });
  return Object.freeze({
    id: resolved.id,
    name: resolved.name,
    nativeCurrency: resolved.nativeCurrency,
    rpcUrls: Object.freeze({
      default: Object.freeze({ http: Object.freeze([url]) }),
      public: Object.freeze({ http: Object.freeze([url]) }),
    }),
    holosol: Object.freeze({
      slug: resolved.slug,
      caip2: resolved.caip2,
      chainIdHex: resolved.chainIdHex,
      maxGetLogsRange: 500_000,
    }),
  });
}

export const holosolEthereum = defineHolosolChain("ethereum");
export const holosolBase = defineHolosolChain("base");
export const holosolArbitrum = defineHolosolChain("arbitrum");
export const holosolOptimism = defineHolosolChain("optimism");
export const holosolPolygon = defineHolosolChain("polygon");
export const holosolAvalanche = defineHolosolChain("avalanche");
export const holosolBnb = defineHolosolChain("bnb");
export const holosolMonad = defineHolosolChain("monad");
export const holosolSei = defineHolosolChain("sei");
export const holosolXlayer = defineHolosolChain("xlayer");
export const holosolHyperEvm = defineHolosolChain("hyperevm");
export const holosolElysium = defineHolosolChain("elysium");
export const holosolRobinhood = defineHolosolChain("robinhood");

// Convenient aliases for chains often missing from stock viem/wagmi bundles
export const robinhoodChain = holosolRobinhood;
export const elysiumChain = holosolElysium;
export const hyperEvmChain = holosolHyperEvm;
export const monadChain = holosolMonad;

export const holosolChains = Object.freeze([
  holosolEthereum,
  holosolBase,
  holosolArbitrum,
  holosolOptimism,
  holosolPolygon,
  holosolAvalanche,
  holosolBnb,
  holosolMonad,
  holosolSei,
  holosolXlayer,
  holosolHyperEvm,
  holosolElysium,
  holosolRobinhood,
]);

export const holosolChainsBySlug = Object.freeze(
  Object.fromEntries(holosolChains.map((c) => [c.holosol.slug, c]))
);

export const holosolChainsById = Object.freeze(
  Object.fromEntries(holosolChains.map((c) => [c.id, c]))
);
