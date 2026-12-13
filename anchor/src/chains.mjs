/**
 * Holosol SuperRPC 14-chain registry (Solana Mainnet + 13 EVM chains),
 * treasury deposit addresses for Zero-SDK `/x402/claim`, and URL builders
 * for both x402 v2 endpoints and Zero-SDK `/s/<token>` plain session URLs.
 */

export const HOLOSOL_UPSTREAM_URL = "https://holosol.xyz";
export const HOLOSOL_RPC_URL = "https://holosol.xyz/rpc";
export const HOLOSOL_WS_URL = "wss://rpc.holosol.xyz/ws";
export const HOLOSOL_GRPC_URL = "https://grpc.holosol.xyz:443";
export const HOLOSOL_CLAIM_URL = "https://holosol.xyz/x402/claim";
export const HOLOSOL_DISCOVERY_URL = "https://holosol.xyz/.well-known/x402.json";
export const SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

export const HOLOSOL_TREASURY = Object.freeze({
  solana: Object.freeze({
    owner: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
    acceptedAssets: Object.freeze(["SOL", "USDC", "USDT", "USDG"]),
    usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    usdcAta: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
    usdtMint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    usdtAta: "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn",
    usdgMint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    usdgAta: "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC",
  }),
  evm: Object.freeze({
    address: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
    acceptedAssets: Object.freeze(["native", "USDC", "USDT", "USDG", "NOFLOWERS"]),
  }),
});

export const HOLOSOL_SOLANA_CHAIN = Object.freeze({
  slug: "solana",
  family: "solana",
  name: "Solana Mainnet",
  caip2: SOLANA_MAINNET_CAIP2,
  rpcPath: "/rpc",
  wsUrl: HOLOSOL_WS_URL,
  grpcUrl: HOLOSOL_GRPC_URL,
  freeProbeMethod: "getVersion",
  uncappedMethods: Object.freeze([
    "getMultipleAccounts(10k)",
    "getSignatureStatuses(10k)",
    "getSignaturesForAddress(10k)",
    "getBlocks(5M)",
    "batch(500)",
  ]),
});

export const HOLOSOL_EVM_CHAINS = Object.freeze({
  ethereum: Object.freeze({
    slug: "ethereum",
    family: "evm",
    chainId: 1,
    chainIdHex: "0x1",
    caip2: "eip155:1",
    name: "Ethereum",
    rpcPath: "/evm/ethereum",
    freeProbeMethod: "eth_chainId",
  }),
  base: Object.freeze({
    slug: "base",
    family: "evm",
    chainId: 8453,
    chainIdHex: "0x2105",
    caip2: "eip155:8453",
    name: "Base",
    rpcPath: "/evm/base",
    freeProbeMethod: "eth_chainId",
  }),
  arbitrum: Object.freeze({
    slug: "arbitrum",
    family: "evm",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    caip2: "eip155:42161",
    name: "Arbitrum One",
    rpcPath: "/evm/arbitrum",
    freeProbeMethod: "eth_chainId",
  }),
  optimism: Object.freeze({
    slug: "optimism",
    family: "evm",
    chainId: 10,
    chainIdHex: "0xa",
    caip2: "eip155:10",
    name: "OP Mainnet",
    rpcPath: "/evm/optimism",
    freeProbeMethod: "eth_chainId",
  }),
  polygon: Object.freeze({
    slug: "polygon",
    family: "evm",
    chainId: 137,
    chainIdHex: "0x89",
    caip2: "eip155:137",
    name: "Polygon PoS",
    rpcPath: "/evm/polygon",
    freeProbeMethod: "eth_chainId",
  }),
  avalanche: Object.freeze({
    slug: "avalanche",
    family: "evm",
    chainId: 43114,
    chainIdHex: "0xa86a",
    caip2: "eip155:43114",
    name: "Avalanche C-Chain",
    rpcPath: "/evm/avalanche",
    freeProbeMethod: "eth_chainId",
  }),
  bnb: Object.freeze({
    slug: "bnb",
    family: "evm",
    chainId: 56,
    chainIdHex: "0x38",
    caip2: "eip155:56",
    name: "BNB Chain",
    rpcPath: "/evm/bnb",
    freeProbeMethod: "eth_chainId",
  }),
  monad: Object.freeze({
    slug: "monad",
    family: "evm",
    chainId: 143,
    chainIdHex: "0x8f",
    caip2: "eip155:143",
    name: "Monad",
    rpcPath: "/evm/monad",
    freeProbeMethod: "eth_chainId",
  }),
  sei: Object.freeze({
    slug: "sei",
    family: "evm",
    chainId: 1329,
    chainIdHex: "0x531",
    caip2: "eip155:1329",
    name: "Sei EVM",
    rpcPath: "/evm/sei",
    freeProbeMethod: "eth_chainId",
  }),
  xlayer: Object.freeze({
    slug: "xlayer",
    family: "evm",
    chainId: 196,
    chainIdHex: "0xc4",
    caip2: "eip155:196",
    name: "X Layer",
    rpcPath: "/evm/xlayer",
    freeProbeMethod: "eth_chainId",
  }),
  hyperevm: Object.freeze({
    slug: "hyperevm",
    family: "evm",
    chainId: 999,
    chainIdHex: "0x3e7",
    caip2: "eip155:999",
    name: "HyperEVM",
    rpcPath: "/evm/hyperevm",
    freeProbeMethod: "eth_chainId",
  }),
  elysium: Object.freeze({
    slug: "elysium",
    family: "evm",
    chainId: 99901,
    chainIdHex: "0x1863d",
    caip2: "eip155:99901",
    name: "Elysium",
    rpcPath: "/evm/elysium",
    freeProbeMethod: "eth_chainId",
  }),
  robinhood: Object.freeze({
    slug: "robinhood",
    family: "evm",
    chainId: 4663,
    chainIdHex: "0x1237",
    caip2: "eip155:4663",
    name: "Robinhood Chain",
    rpcPath: "/evm/robinhood",
    freeProbeMethod: "eth_chainId",
  }),
});

export const HOLOSOL_CHAINS = Object.freeze({
  solana: HOLOSOL_SOLANA_CHAIN,
  ...HOLOSOL_EVM_CHAINS,
});

export const HOLOSOL_CHAIN_SLUGS = Object.freeze(Object.keys(HOLOSOL_CHAINS));

const CHAIN_ALIASES = Object.freeze({
  sol: "solana",
  "mainnet-beta": "solana",
  mainnet: "solana",
  [SOLANA_MAINNET_CAIP2.toLowerCase()]: "solana",
  "1": "ethereum",
  "0x1": "ethereum",
  eth: "ethereum",
  "eip155:1": "ethereum",
  "8453": "base",
  "0x2105": "base",
  "eip155:8453": "base",
  "42161": "arbitrum",
  "0xa4b1": "arbitrum",
  arb: "arbitrum",
  "eip155:42161": "arbitrum",
  "10": "optimism",
  "0xa": "optimism",
  op: "optimism",
  "eip155:10": "optimism",
  "137": "polygon",
  "0x89": "polygon",
  matic: "polygon",
  pol: "polygon",
  "eip155:137": "polygon",
  "43114": "avalanche",
  "0xa86a": "avalanche",
  avax: "avalanche",
  "eip155:43114": "avalanche",
  "56": "bnb",
  "0x38": "bnb",
  bsc: "bnb",
  "eip155:56": "bnb",
  "143": "monad",
  "0x8f": "monad",
  "eip155:143": "monad",
  "1329": "sei",
  "0x531": "sei",
  "eip155:1329": "sei",
  "196": "xlayer",
  "0xc4": "xlayer",
  "eip155:196": "xlayer",
  "999": "hyperevm",
  "0x3e7": "hyperevm",
  hype: "hyperevm",
  "eip155:999": "hyperevm",
  "99901": "elysium",
  "0x1863d": "elysium",
  "eip155:99901": "elysium",
  "4663": "robinhood",
  "0x1237": "robinhood",
  rh: "robinhood",
  "eip155:4663": "robinhood",
});

export function normalizeBaseUrl(baseUrl = HOLOSOL_UPSTREAM_URL) {
  return String(baseUrl || HOLOSOL_UPSTREAM_URL).trim().replace(/\/+$/, "");
}

export function resolveHolosolChain(chain) {
  const key = String(chain ?? "").trim().toLowerCase();
  if (!key) return null;
  if (key in HOLOSOL_CHAINS) return HOLOSOL_CHAINS[key];
  const alias = CHAIN_ALIASES[key];
  return alias ? HOLOSOL_CHAINS[alias] : null;
}

export function resolveEvmChain(chain) {
  const resolved = resolveHolosolChain(chain);
  return resolved && resolved.family === "evm" ? resolved : null;
}

/**
 * Validate a Zero-SDK session token against path traversal or whitespace injection.
 */
export function assertValidSessionToken(token) {
  const clean = String(token ?? "").trim();
  if (!clean) {
    throw new Error("Holosol session token cannot be empty");
  }
  if (!/^[A-Za-z0-9_-]{6,256}$/.test(clean)) {
    throw new Error("Invalid Holosol session token format (expected URL-safe alphanumeric/dash/underscore)");
  }
  return clean;
}

/**
 * Build a direct x402 v2 RPC endpoint for any of the 14 Holosol chains.
 */
export function getHolosolRpcUrl(chain = "solana", baseUrl = HOLOSOL_UPSTREAM_URL) {
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(`Unknown Holosol chain '${chain}'. Supported: ${HOLOSOL_CHAIN_SLUGS.join(", ")}`);
  }
  return `${normalizeBaseUrl(baseUrl)}${resolved.rpcPath}`;
}

export function getHolosolEvmUrl(chain, baseUrl = HOLOSOL_UPSTREAM_URL) {
  const resolved = resolveEvmChain(chain);
  if (!resolved) {
    throw new Error(
      `Unknown Holosol EVM chain '${chain}'. Supported: ${Object.keys(HOLOSOL_EVM_CHAINS).join(", ")}`
    );
  }
  return `${normalizeBaseUrl(baseUrl)}/evm/${resolved.slug}`;
}

/**
 * Build a Zero-SDK plain session URL for any of the 14 Holosol chains:
 *   - Solana: https://holosol.xyz/s/<token>
 *   - EVM:    https://holosol.xyz/s/<token>/evm/<chain>
 */
export function buildHolosolSessionUrl(token, chain = "solana", baseUrl = HOLOSOL_UPSTREAM_URL) {
  const cleanToken = assertValidSessionToken(token);
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(`Unknown Holosol chain '${chain}'. Supported: ${HOLOSOL_CHAIN_SLUGS.join(", ")}`);
  }
  const base = normalizeBaseUrl(baseUrl);
  if (resolved.family === "solana") {
    return `${base}/s/${cleanToken}`;
  }
  return `${base}/s/${cleanToken}/evm/${resolved.slug}`;
}

/**
 * Build a map of all 14 Zero-SDK session URLs for a single universal session token.
 */
export function buildAllSessionUrls(token, baseUrl = HOLOSOL_UPSTREAM_URL) {
  const cleanToken = assertValidSessionToken(token);
  const out = {};
  for (const slug of HOLOSOL_CHAIN_SLUGS) {
    out[slug] = buildHolosolSessionUrl(cleanToken, slug, baseUrl);
  }
  return out;
}

/**
 * Parse a Zero-SDK `/s/<token>` or `/s/<token>/evm/<chain>` URL.
 * Returns null if the input is not a Holosol session URL.
 */
export function parseHolosolSessionUrl(urlString) {
  if (!urlString || typeof urlString !== "string") return null;
  let parsed;
  try {
    parsed = new URL(urlString.trim());
  } catch {
    return null;
  }
  const solMatch = parsed.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,256})\/?$/);
  if (solMatch) {
    return {
      baseUrl: parsed.origin,
      token: solMatch[1],
      chain: "solana",
      family: "solana",
      url: `${parsed.origin}/s/${solMatch[1]}`,
    };
  }
  const evmMatch = parsed.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,256})\/evm\/([A-Za-z0-9_-]+)\/?$/);
  if (evmMatch) {
    const resolved = resolveEvmChain(evmMatch[2]);
    if (!resolved) return null;
    return {
      baseUrl: parsed.origin,
      token: evmMatch[1],
      chain: resolved.slug,
      family: "evm",
      url: `${parsed.origin}/s/${evmMatch[1]}/evm/${resolved.slug}`,
    };
  }
  return null;
}
