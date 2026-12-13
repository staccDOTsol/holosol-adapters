export const HOLOSOL_DEFAULT_BASE_URL = "https://holosol.xyz";
export const HOLOSOL_DEFAULT_FTL_URL = "https://ftl.holosol.xyz";
export const HOLOSOL_MCP_URL = "https://holosol.xyz/mcp";
export const HOLOSOL_MCP_ID = "xyz.holosol/superrpc";
export const FTL_LP_ZAP_PROGRAM_ID = "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ";

export const HOLOSOL_TREASURY = Object.freeze({
  solana: Object.freeze({
    owner: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
    usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    usdcAta: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
    usdtMint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    usdtAta: "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn",
    usdgMint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    usdgAta: "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC",
  }),
  evm: Object.freeze({
    treasury: "0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1",
    acceptedAssets: Object.freeze(["native", "USDC", "USDT", "USDG", "NOFLOWERS"]),
  }),
});

export const HOLOSOL_CHAINS = Object.freeze([
  Object.freeze({
    slug: "solana",
    name: "Solana Mainnet",
    family: "solana",
    caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    chainId: null,
    chainIdHex: null,
    nativeSymbol: "SOL",
    rpcPath: "/rpc",
    bareMetalEndpoint: "https://rpc.holosol.xyz",
    wsEndpoint: "wss://rpc.holosol.xyz/ws",
    grpcEndpoint: "https://grpc.holosol.xyz:443",
    freeProbeMethod: "getVersion",
    uncappedMethods: Object.freeze([
      "getMultipleAccounts(10k)",
      "getSignatureStatuses(10k)",
      "getSignaturesForAddress(10k)",
      "getBlocks(5M)",
      "batch(500)",
    ]),
  }),
  Object.freeze({
    slug: "ethereum",
    name: "Ethereum",
    family: "evm",
    caip2: "eip155:1",
    chainId: 1,
    chainIdHex: "0x1",
    nativeSymbol: "ETH",
    rpcPath: "/evm/ethereum",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "base",
    name: "Base",
    family: "evm",
    caip2: "eip155:8453",
    chainId: 8453,
    chainIdHex: "0x2105",
    nativeSymbol: "ETH",
    rpcPath: "/evm/base",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "arbitrum",
    name: "Arbitrum One",
    family: "evm",
    caip2: "eip155:42161",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    nativeSymbol: "ETH",
    rpcPath: "/evm/arbitrum",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "optimism",
    name: "OP Mainnet",
    family: "evm",
    caip2: "eip155:10",
    chainId: 10,
    chainIdHex: "0xa",
    nativeSymbol: "ETH",
    rpcPath: "/evm/optimism",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "polygon",
    name: "Polygon PoS",
    family: "evm",
    caip2: "eip155:137",
    chainId: 137,
    chainIdHex: "0x89",
    nativeSymbol: "POL",
    rpcPath: "/evm/polygon",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "avalanche",
    name: "Avalanche C-Chain",
    family: "evm",
    caip2: "eip155:43114",
    chainId: 43114,
    chainIdHex: "0xa86a",
    nativeSymbol: "AVAX",
    rpcPath: "/evm/avalanche",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "bnb",
    name: "BNB Chain",
    family: "evm",
    caip2: "eip155:56",
    chainId: 56,
    chainIdHex: "0x38",
    nativeSymbol: "BNB",
    rpcPath: "/evm/bnb",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "monad",
    name: "Monad",
    family: "evm",
    caip2: "eip155:143",
    chainId: 143,
    chainIdHex: "0x8f",
    nativeSymbol: "MON",
    rpcPath: "/evm/monad",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "sei",
    name: "Sei EVM",
    family: "evm",
    caip2: "eip155:1329",
    chainId: 1329,
    chainIdHex: "0x531",
    nativeSymbol: "SEI",
    rpcPath: "/evm/sei",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "xlayer",
    name: "X Layer",
    family: "evm",
    caip2: "eip155:196",
    chainId: 196,
    chainIdHex: "0xc4",
    nativeSymbol: "OKB",
    rpcPath: "/evm/xlayer",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "hyperevm",
    name: "HyperEVM",
    family: "evm",
    caip2: "eip155:999",
    chainId: 999,
    chainIdHex: "0x3e7",
    nativeSymbol: "HYPE",
    rpcPath: "/evm/hyperevm",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "elysium",
    name: "Elysium",
    family: "evm",
    caip2: "eip155:99901",
    chainId: 99901,
    chainIdHex: "0x1863d",
    nativeSymbol: "ELS",
    rpcPath: "/evm/elysium",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
  Object.freeze({
    slug: "robinhood",
    name: "Robinhood Chain",
    family: "evm",
    caip2: "eip155:4663",
    chainId: 4663,
    chainIdHex: "0x1237",
    nativeSymbol: "ETH",
    rpcPath: "/evm/robinhood",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)", "batch(500)"]),
  }),
]);

export const CHAIN_MAP = Object.freeze(
  Object.fromEntries(HOLOSOL_CHAINS.map((chain) => [chain.slug, chain]))
);

export const CHAIN_ALIASES = Object.freeze({
  sol: "solana",
  "solana-mainnet": "solana",
  "solana:5eykt4usfv8p8njdtrepy1vzqkqzkvdp": "solana",
  eth: "ethereum",
  mainnet: "ethereum",
  "1": "ethereum",
  "0x1": "ethereum",
  "eip155:1": "ethereum",
  "8453": "base",
  "0x2105": "base",
  "eip155:8453": "base",
  arb: "arbitrum",
  "arbitrum-one": "arbitrum",
  "42161": "arbitrum",
  "0xa4b1": "arbitrum",
  "eip155:42161": "arbitrum",
  op: "optimism",
  "op-mainnet": "optimism",
  "10": "optimism",
  "0xa": "optimism",
  "eip155:10": "optimism",
  matic: "polygon",
  pol: "polygon",
  "polygon-pos": "polygon",
  "137": "polygon",
  "0x89": "polygon",
  "eip155:137": "polygon",
  avax: "avalanche",
  "avalanche-c": "avalanche",
  "43114": "avalanche",
  "0xa86a": "avalanche",
  "eip155:43114": "avalanche",
  bsc: "bnb",
  "bnb-chain": "bnb",
  "56": "bnb",
  "0x38": "bnb",
  "eip155:56": "bnb",
  mon: "monad",
  "143": "monad",
  "0x8f": "monad",
  "eip155:143": "monad",
  "sei-evm": "sei",
  "1329": "sei",
  "0x531": "sei",
  "eip155:1329": "sei",
  "x-layer": "xlayer",
  okx: "xlayer",
  "196": "xlayer",
  "0xc4": "xlayer",
  "eip155:196": "xlayer",
  hyperliquid: "hyperevm",
  hype: "hyperevm",
  "999": "hyperevm",
  "0x3e7": "hyperevm",
  "eip155:999": "hyperevm",
  els: "elysium",
  "99901": "elysium",
  "0x1863d": "elysium",
  "eip155:99901": "elysium",
  hood: "robinhood",
  "robinhood-chain": "robinhood",
  "4663": "robinhood",
  "0x1237": "robinhood",
  "eip155:4663": "robinhood",
});

const SAFE_SESSION_TOKEN_RE = /^[A-Za-z0-9._-]{8,256}$/;

export function normalizeBaseUrl(url, fallback = HOLOSOL_DEFAULT_BASE_URL) {
  const raw = typeof url === "string" && url.trim() ? url.trim() : fallback;
  return raw.replace(/\/+$/, "");
}

export function validateSessionToken(token) {
  if (typeof token !== "string") {
    throw new Error("Holosol session token must be a string");
  }
  const trimmed = token.trim();
  if (!SAFE_SESSION_TOKEN_RE.test(trimmed) || trimmed.includes("..")) {
    throw new Error(
      "Invalid Holosol session token format: expected 8 to 256 URL-safe characters without path segments"
    );
  }
  return trimmed;
}

export function resolveChain(input) {
  if (input && typeof input === "object" && typeof input.slug === "string") {
    const known = CHAIN_MAP[input.slug.toLowerCase()];
    if (known) return known;
  }
  if (typeof input === "number" && Number.isInteger(input)) {
    const slug = CHAIN_ALIASES[String(input)];
    if (slug) return CHAIN_MAP[slug];
  }
  if (typeof input === "string") {
    const key = input.trim().toLowerCase();
    if (!key) return null;
    if (CHAIN_MAP[key]) return CHAIN_MAP[key];
    const aliased = CHAIN_ALIASES[key];
    if (aliased) return CHAIN_MAP[aliased];
  }
  return null;
}

export function requireChain(input) {
  const chain = resolveChain(input);
  if (!chain) {
    const supported = HOLOSOL_CHAINS.map((c) => c.slug).join(", ");
    throw new Error(`Unsupported Holosol chain "${input}". Supported 14 chains: ${supported}`);
  }
  return chain;
}

export function buildRpcUrl(chainInput, options = {}) {
  const chain = requireChain(chainInput);
  const baseUrl = normalizeBaseUrl(options.baseUrl, HOLOSOL_DEFAULT_BASE_URL);
  const sessionToken = options.sessionToken ? validateSessionToken(options.sessionToken) : null;

  if (sessionToken) {
    return chain.family === "solana"
      ? `${baseUrl}/s/${sessionToken}`
      : `${baseUrl}/s/${sessionToken}/evm/${chain.slug}`;
  }
  return `${baseUrl}${chain.rpcPath}`;
}

export function buildAllSessionUrls(sessionToken, baseUrl = HOLOSOL_DEFAULT_BASE_URL) {
  const token = validateSessionToken(sessionToken);
  const base = normalizeBaseUrl(baseUrl, HOLOSOL_DEFAULT_BASE_URL);
  const evm = {};
  for (const chain of HOLOSOL_CHAINS) {
    if (chain.family === "evm") {
      evm[chain.slug] = `${base}/s/${token}/evm/${chain.slug}`;
    }
  }
  return {
    token,
    solana: `${base}/s/${token}`,
    evm,
  };
}
