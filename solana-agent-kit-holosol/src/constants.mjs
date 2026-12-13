/**
 * Canonical constants for Holosol SuperRPC (14 chains, x402 v2 + Zero-SDK /x402/claim)
 * and FTL v4.1.0 Atomic Composer (lp-zap ETZVHjJs..., 37 Solana DEXs).
 */

export const HOLOSOL_BASE_URL = "https://holosol.xyz";
export const HOLOSOL_SOLANA_RPC_URL = "https://holosol.xyz/rpc";
export const HOLOSOL_CLAIM_PATH = "/x402/claim";
export const HOLOSOL_PRICING_PATH = "/x402/pricing";
export const HOLOSOL_WELL_KNOWN_X402_PATH = "/.well-known/x402.json";
export const HOLOSOL_MCP_URL = "https://holosol.xyz/mcp";

export const FTL_BASE_URL = "https://ftl.holosol.xyz";
export const FTL_LP_ZAP_PROGRAM_ID = "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ";
export const FTL_LP_ZAP_FEE_BPS = 1;
export const FTL_LP_ZAP_FEE_RECIPIENT = "331nEBz4i3XjyaUHVyHnpw9xBoW7D6P1qMPnUPd76Mth";
export const FTL_INDEXED_DEX_COUNT = 37;

export const X402_VERSION = 2;
export const HEADER_PAYMENT_REQUIRED = "PAYMENT-REQUIRED";
export const HEADER_PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE";
export const HEADER_PAYMENT_RESPONSE = "PAYMENT-RESPONSE";
export const HEADER_HOLOSOL_SESSION = "X-Holosol-Session";

export const HOLOSOL_MAX_GMA_KEYS = 10_000;
export const HOLOSOL_MAX_GSFA_LIMIT = 10_000;
export const HOLOSOL_MAX_GET_BLOCKS_SPAN = 5_000_000;
export const HOLOSOL_MAX_ETH_GET_LOGS_SPAN = 500_000;
export const HOLOSOL_MAX_JSONRPC_BATCH = 500;

export const SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

export const HOLOSOL_TREASURIES = Object.freeze({
  solana: Object.freeze({
    solOwner: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
    usdcAta: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
    usdtAta: "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn",
    usdgAta: "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC",
  }),
  evm: "0x8A193833B5a78DB53E70e3a4a4f9bbb5975F3FC1",
});

export const SOLANA_ACCEPTED_MINTS = Object.freeze({
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  WSOL: "So11111111111111111111111111111111111111112",
});

export const HOLOSOL_FACILITATORS = Object.freeze({
  payai: Object.freeze({
    id: "payai",
    url: "https://facilitator.payai.network",
    feePayer: "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww",
    supportsMemo: true,
    minMicroUsdc: 100,
  }),
  kobaru: Object.freeze({
    id: "kobaru",
    url: "https://facilitator.kobaru.io",
    feePayer: "DGPxUsg8CXEAaniz7Qo5jXJpn5oGGBtWKQGcF2Z9XjKi",
    supportsMemo: false,
    minMicroUsdc: 100,
  }),
  ultravioleta: Object.freeze({
    id: "ultravioleta",
    url: "https://facilitator.ultravioletadao.xyz",
    feePayer: "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq",
    supportsMemo: true,
    minMicroUsdc: 100,
  }),
});

/**
 * All 14 Holosol SuperRPC chains (1 Solana + 13 EVM chains including Robinhood Chain 4663).
 */
export const HOLOSOL_CHAINS = Object.freeze({
  solana: Object.freeze({
    slug: "solana",
    kind: "solana",
    name: "Solana Mainnet",
    caip2: SOLANA_MAINNET_CAIP2,
    chainId: null,
    chainIdHex: null,
    rpcPath: "/rpc",
    freeProbes: Object.freeze(["getHealth", "getVersion"]),
    acceptedClaimAssets: Object.freeze(["SOL", "USDC", "USDT", "USDG"]),
  }),
  ethereum: Object.freeze({
    slug: "ethereum",
    kind: "evm",
    name: "Ethereum",
    caip2: "eip155:1",
    chainId: 1,
    chainIdHex: "0x1",
    rpcPath: "/evm/ethereum",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["ETH", "USDC", "USDT", "USDG"]),
  }),
  base: Object.freeze({
    slug: "base",
    kind: "evm",
    name: "Base",
    caip2: "eip155:8453",
    chainId: 8453,
    chainIdHex: "0x2105",
    rpcPath: "/evm/base",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["ETH", "USDC", "USDT", "USDG"]),
  }),
  arbitrum: Object.freeze({
    slug: "arbitrum",
    kind: "evm",
    name: "Arbitrum One",
    caip2: "eip155:42161",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    rpcPath: "/evm/arbitrum",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["ETH", "USDC", "USDT", "USDG"]),
  }),
  optimism: Object.freeze({
    slug: "optimism",
    kind: "evm",
    name: "OP Mainnet",
    caip2: "eip155:10",
    chainId: 10,
    chainIdHex: "0xa",
    rpcPath: "/evm/optimism",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["ETH", "USDC", "USDT", "USDG"]),
  }),
  polygon: Object.freeze({
    slug: "polygon",
    kind: "evm",
    name: "Polygon PoS",
    caip2: "eip155:137",
    chainId: 137,
    chainIdHex: "0x89",
    rpcPath: "/evm/polygon",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["POL", "USDC", "USDT", "USDG"]),
  }),
  avalanche: Object.freeze({
    slug: "avalanche",
    kind: "evm",
    name: "Avalanche C-Chain",
    caip2: "eip155:43114",
    chainId: 43114,
    chainIdHex: "0xa86a",
    rpcPath: "/evm/avalanche",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["AVAX", "USDC", "USDT", "USDG"]),
  }),
  bnb: Object.freeze({
    slug: "bnb",
    kind: "evm",
    name: "BNB Chain",
    caip2: "eip155:56",
    chainId: 56,
    chainIdHex: "0x38",
    rpcPath: "/evm/bnb",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["BNB", "USDC", "USDT", "USDG"]),
  }),
  monad: Object.freeze({
    slug: "monad",
    kind: "evm",
    name: "Monad",
    caip2: "eip155:143",
    chainId: 143,
    chainIdHex: "0x8f",
    rpcPath: "/evm/monad",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["MON", "USDC", "USDT", "USDG"]),
  }),
  sei: Object.freeze({
    slug: "sei",
    kind: "evm",
    name: "Sei EVM",
    caip2: "eip155:1329",
    chainId: 1329,
    chainIdHex: "0x531",
    rpcPath: "/evm/sei",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["SEI", "USDC", "USDT", "USDG"]),
  }),
  xlayer: Object.freeze({
    slug: "xlayer",
    kind: "evm",
    name: "X Layer",
    caip2: "eip155:196",
    chainId: 196,
    chainIdHex: "0xc4",
    rpcPath: "/evm/xlayer",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["OKB", "USDC", "USDT", "USDG"]),
  }),
  hyperevm: Object.freeze({
    slug: "hyperevm",
    kind: "evm",
    name: "HyperEVM",
    caip2: "eip155:999",
    chainId: 999,
    chainIdHex: "0x3e7",
    rpcPath: "/evm/hyperevm",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["HYPE", "USDC", "USDT", "USDG"]),
  }),
  elysium: Object.freeze({
    slug: "elysium",
    kind: "evm",
    name: "Elysium",
    caip2: "eip155:99901",
    chainId: 99901,
    chainIdHex: "0x1863d",
    rpcPath: "/evm/elysium",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["ELS", "USDC", "USDT", "USDG", "NOFLOWERS"]),
  }),
  robinhood: Object.freeze({
    slug: "robinhood",
    kind: "evm",
    name: "Robinhood Chain",
    caip2: "eip155:4663",
    chainId: 4663,
    chainIdHex: "0x1237",
    rpcPath: "/evm/robinhood",
    freeProbes: Object.freeze(["eth_chainId"]),
    acceptedClaimAssets: Object.freeze(["ETH", "USDC", "USDT", "USDG"]),
  }),
});

export const HOLOSOL_CHAIN_SLUGS = Object.freeze(Object.keys(HOLOSOL_CHAINS));
export const HOLOSOL_EVM_CHAIN_SLUGS = Object.freeze(
  HOLOSOL_CHAIN_SLUGS.filter((slug) => HOLOSOL_CHAINS[slug].kind === "evm")
);

export const CHAIN_ALIASES = Object.freeze({
  sol: "solana",
  "solana-mainnet": "solana",
  "mainnet-beta": "solana",
  "1": "ethereum",
  eth: "ethereum",
  mainnet: "ethereum",
  "8453": "base",
  "42161": "arbitrum",
  arb: "arbitrum",
  "10": "optimism",
  op: "optimism",
  "137": "polygon",
  matic: "polygon",
  pol: "polygon",
  "43114": "avalanche",
  avax: "avalanche",
  "56": "bnb",
  bsc: "bnb",
  "143": "monad",
  "1329": "sei",
  "196": "xlayer",
  "999": "hyperevm",
  "99901": "elysium",
  "4663": "robinhood",
  "0x1237": "robinhood",
});

export function resolveHolosolChain(chain) {
  const key = String(chain ?? "").trim().toLowerCase();
  if (!key) return null;
  if (key in HOLOSOL_CHAINS) return HOLOSOL_CHAINS[key];
  const alias = CHAIN_ALIASES[key];
  return alias ? HOLOSOL_CHAINS[alias] : null;
}

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOLANA_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
const EVM_TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export function isValidBase58Pubkey(value) {
  return typeof value === "string" && BASE58_RE.test(value.trim());
}

export function isValidSolanaSignature(value) {
  return typeof value === "string" && SOLANA_SIG_RE.test(value.trim());
}

export function isValidEvmTxHash(value) {
  return typeof value === "string" && EVM_TX_HASH_RE.test(value.trim());
}
