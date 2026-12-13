/**
 * Authoritative Holosol SuperRPC 14-chain registry and constants.
 * Mirrors https://holosol.xyz/.well-known/x402.json
 */

export const HOLOSOL_BASE_URL = "https://holosol.xyz";
export const HOLOSOL_SOLANA_RPC_URL = "https://holosol.xyz/rpc";
export const HOLOSOL_SOLANA_BARE_METAL_URL = "https://rpc.holosol.xyz";
export const HOLOSOL_SOLANA_WS_URL = "wss://rpc.holosol.xyz/ws";
export const HOLOSOL_SOLANA_GRPC_URL = "https://grpc.holosol.xyz:443";
export const HOLOSOL_CLAIM_ENDPOINT = "https://holosol.xyz/x402/claim";
export const HOLOSOL_DISCOVERY_URL = "https://holosol.xyz/.well-known/x402.json";
export const HOLOSOL_MCP_URL = "https://holosol.xyz/mcp";

export const HOLOSOL_TREASURY = Object.freeze({
  solanaSol: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
  solanaUsdcAta: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
  evm: "0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1",
  acceptedSolanaAssets: Object.freeze(["SOL", "USDC", "USDT", "USDG"]),
  acceptedEvmAssets: Object.freeze(["native", "USDC", "USDT", "USDG", "NOFLOWERS"]),
});

export const HOLOSOL_LIMITS = Object.freeze({
  getMultipleAccounts: 10_000,
  getSignatureStatuses: 10_000,
  getSignaturesForAddress: 10_000,
  getBlocks: 5_000_000,
  ethGetLogs: 500_000,
  jsonRpcBatch: 500,
});

export const HOLOSOL_FACILITATOR_PREFERENCE = Object.freeze([
  "payai",
  "kobaru",
  "ultravioleta",
  "dexter",
  "mogami",
  "holosol-native",
]);

/**
 * All 14 Holosol SuperRPC chains (1 Solana + 13 EVM).
 */
export const HOLOSOL_CHAINS = Object.freeze({
  solana: Object.freeze({
    slug: "solana",
    name: "Solana Mainnet",
    family: "solana",
    caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    chainId: null,
    chainIdHex: null,
    rpcPath: "/rpc",
    rpcEndpoint: "https://holosol.xyz/rpc",
    bareMetalEndpoint: "https://rpc.holosol.xyz",
    wsEndpoint: "wss://rpc.holosol.xyz/ws",
    grpcEndpoint: "https://grpc.holosol.xyz:443",
    freeProbeMethod: "getVersion",
    uncappedMethods: Object.freeze([
      "getMultipleAccounts",
      "getSignatureStatuses",
      "getSignaturesForAddress",
      "getBlocks",
      "batch(500)",
    ]),
  }),
  ethereum: Object.freeze({
    slug: "ethereum",
    name: "Ethereum",
    family: "evm",
    caip2: "eip155:1",
    chainId: 1,
    chainIdHex: "0x1",
    rpcPath: "/evm/ethereum",
    rpcEndpoint: "https://holosol.xyz/evm/ethereum",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  base: Object.freeze({
    slug: "base",
    name: "Base",
    family: "evm",
    caip2: "eip155:8453",
    chainId: 8453,
    chainIdHex: "0x2105",
    rpcPath: "/evm/base",
    rpcEndpoint: "https://holosol.xyz/evm/base",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  arbitrum: Object.freeze({
    slug: "arbitrum",
    name: "Arbitrum One",
    family: "evm",
    caip2: "eip155:42161",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    rpcPath: "/evm/arbitrum",
    rpcEndpoint: "https://holosol.xyz/evm/arbitrum",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  optimism: Object.freeze({
    slug: "optimism",
    name: "OP Mainnet",
    family: "evm",
    caip2: "eip155:10",
    chainId: 10,
    chainIdHex: "0xa",
    rpcPath: "/evm/optimism",
    rpcEndpoint: "https://holosol.xyz/evm/optimism",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  polygon: Object.freeze({
    slug: "polygon",
    name: "Polygon PoS",
    family: "evm",
    caip2: "eip155:137",
    chainId: 137,
    chainIdHex: "0x89",
    rpcPath: "/evm/polygon",
    rpcEndpoint: "https://holosol.xyz/evm/polygon",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  avalanche: Object.freeze({
    slug: "avalanche",
    name: "Avalanche C-Chain",
    family: "evm",
    caip2: "eip155:43114",
    chainId: 43114,
    chainIdHex: "0xa86a",
    rpcPath: "/evm/avalanche",
    rpcEndpoint: "https://holosol.xyz/evm/avalanche",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  bnb: Object.freeze({
    slug: "bnb",
    name: "BNB Chain",
    family: "evm",
    caip2: "eip155:56",
    chainId: 56,
    chainIdHex: "0x38",
    rpcPath: "/evm/bnb",
    rpcEndpoint: "https://holosol.xyz/evm/bnb",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  monad: Object.freeze({
    slug: "monad",
    name: "Monad",
    family: "evm",
    caip2: "eip155:143",
    chainId: 143,
    chainIdHex: "0x8f",
    rpcPath: "/evm/monad",
    rpcEndpoint: "https://holosol.xyz/evm/monad",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  sei: Object.freeze({
    slug: "sei",
    name: "Sei EVM",
    family: "evm",
    caip2: "eip155:1329",
    chainId: 1329,
    chainIdHex: "0x531",
    rpcPath: "/evm/sei",
    rpcEndpoint: "https://holosol.xyz/evm/sei",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  xlayer: Object.freeze({
    slug: "xlayer",
    name: "X Layer",
    family: "evm",
    caip2: "eip155:196",
    chainId: 196,
    chainIdHex: "0xc4",
    rpcPath: "/evm/xlayer",
    rpcEndpoint: "https://holosol.xyz/evm/xlayer",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  hyperevm: Object.freeze({
    slug: "hyperevm",
    name: "HyperEVM",
    family: "evm",
    caip2: "eip155:999",
    chainId: 999,
    chainIdHex: "0x3e7",
    rpcPath: "/evm/hyperevm",
    rpcEndpoint: "https://holosol.xyz/evm/hyperevm",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  elysium: Object.freeze({
    slug: "elysium",
    name: "Elysium",
    family: "evm",
    caip2: "eip155:99901",
    chainId: 99901,
    chainIdHex: "0x1863d",
    rpcPath: "/evm/elysium",
    rpcEndpoint: "https://holosol.xyz/evm/elysium",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
  robinhood: Object.freeze({
    slug: "robinhood",
    name: "Robinhood Chain",
    family: "evm",
    caip2: "eip155:4663",
    chainId: 4663,
    chainIdHex: "0x1237",
    rpcPath: "/evm/robinhood",
    rpcEndpoint: "https://holosol.xyz/evm/robinhood",
    freeProbeMethod: "eth_chainId",
    uncappedMethods: Object.freeze(["eth_getLogs(500k)"]),
  }),
});

export const HOLOSOL_CHAIN_LIST = Object.freeze(Object.values(HOLOSOL_CHAINS));
export const HOLOSOL_EVM_CHAINS = Object.freeze(
  HOLOSOL_CHAIN_LIST.filter((c) => c.family === "evm"),
);

const ALIAS_MAP = new Map([
  ["sol", "solana"],
  ["solana-mainnet", "solana"],
  ["mainnet-beta", "solana"],
  ["eth", "ethereum"],
  ["mainnet", "ethereum"],
  ["arb", "arbitrum"],
  ["arbitrum-one", "arbitrum"],
  ["op", "optimism"],
  ["matic", "polygon"],
  ["avax", "avalanche"],
  ["bsc", "bnb"],
  ["4663", "robinhood"],
]);

/**
 * Resolve any chain specifier (slug, alias, numeric chainId, hex chainId, CAIP-2, or { id } object)
 * to a canonical Holosol chain descriptor.
 */
export function resolveHolosolChain(input = "solana") {
  if (input && typeof input === "object") {
    if (typeof input.slug === "string") return resolveHolosolChain(input.slug);
    if (typeof input.id === "number" || typeof input.id === "string") {
      return resolveHolosolChain(input.id);
    }
  }

  if (typeof input === "number") {
    const byId = HOLOSOL_CHAIN_LIST.find((c) => c.chainId === input);
    if (byId) return byId;
    throw new Error(`Unsupported Holosol chainId: ${input}`);
  }

  const raw = String(input ?? "").trim().toLowerCase();
  if (!raw) throw new Error("Chain specifier is required");

  if (HOLOSOL_CHAINS[raw]) return HOLOSOL_CHAINS[raw];

  const aliased = ALIAS_MAP.get(raw);
  if (aliased && HOLOSOL_CHAINS[aliased]) return HOLOSOL_CHAINS[aliased];

  const byCaip2 = HOLOSOL_CHAIN_LIST.find((c) => c.caip2.toLowerCase() === raw);
  if (byCaip2) return byCaip2;

  const byHex = HOLOSOL_CHAIN_LIST.find((c) => c.chainIdHex && c.chainIdHex.toLowerCase() === raw);
  if (byHex) return byHex;

  if (/^\d+$/.test(raw)) {
    const parsed = Number(raw);
    const byNumeric = HOLOSOL_CHAIN_LIST.find((c) => c.chainId === parsed);
    if (byNumeric) return byNumeric;
  }

  throw new Error(
    `Unsupported Holosol chain "${input}". Supported: ${HOLOSOL_CHAIN_LIST.map((c) => c.slug).join(", ")}`,
  );
}

/**
 * Build either a direct x402 endpoint URL or a Zero-SDK plain session URL (/s/<token> or /s/<token>/evm/<chain>).
 */
export function buildHolosolRpcUrl(chain = "solana", options = {}) {
  const baseUrl = String(options.baseUrl ?? HOLOSOL_BASE_URL).replace(/\/+$/, "");
  const info = resolveHolosolChain(chain);
  const token = options.sessionToken ? String(options.sessionToken).trim() : "";

  if (token) {
    if (/[/?#\s]/.test(token)) {
      throw new Error("Invalid Holosol session token format");
    }
    const encoded = encodeURIComponent(token);
    if (info.family === "solana") {
      return `${baseUrl}/s/${encoded}`;
    }
    return `${baseUrl}/s/${encoded}/evm/${info.slug}`;
  }

  return `${baseUrl}${info.rpcPath}`;
}
