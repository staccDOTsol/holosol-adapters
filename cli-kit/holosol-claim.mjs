#!/usr/bin/env node
/**
 * holosol-claim.mjs: Zero-dependency Holosol SuperRPC CLI & library
 *
 * Supports BOTH:
 *   1. Zero-SDK plain-URL sessions: POST /x402/claim -> /s/<token> & /s/<token>/evm/<chain>
 *      across all 14 Holosol chains (Solana + 13 EVM chains) for stock solana-cli,
 *      agave, cast, forge, anvil, and any unmodified RPC client.
 *   2. Native x402 v2 per-call negotiation: HTTP 402 PAYMENT-REQUIRED decoding,
 *      external signer delegation, PAYMENT-SIGNATURE retry, and PAYMENT-RESPONSE
 *      sessionToken extraction.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const DEFAULT_BASE_URL = "https://holosol.xyz";
export const SOLANA_TREASURY = "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv";
export const SOLANA_USDC_ATA = "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK";
export const SOLANA_USDT_ATA = "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn";
export const SOLANA_USDG_ATA = "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC";
export const EVM_TREASURY = "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1";
export const SOLANA_WS_URL = "wss://rpc.holosol.xyz/ws";
export const SOLANA_GRPC_URL = "https://grpc.holosol.xyz:443";
export const SOLANA_BARE_METAL_URL = "https://rpc.holosol.xyz";
export const MAX_PAYMENT_REQUIRED_BYTES = 12288;

const CHAIN_LIST = [
  {
    slug: "solana",
    name: "Solana Mainnet",
    family: "solana",
    caip2: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    chainId: null,
    chainIdHex: null,
    directPath: "/rpc",
    freeProbeMethod: "getVersion",
    defaultQuoteMethod: "getSlot",
    nativeAsset: "SOL",
    acceptedAssets: ["SOL", "USDC", "USDT", "USDG"],
    treasury: SOLANA_TREASURY,
    envVar: "HOLOSOL_RPC_SOLANA",
    cliEnvVar: "SOLANA_RPC_URL",
    wsEndpoint: SOLANA_WS_URL,
    grpcEndpoint: SOLANA_GRPC_URL,
    bareMetalEndpoint: SOLANA_BARE_METAL_URL,
    uncappedMethods: [
      "getMultipleAccounts(10k)",
      "getSignatureStatuses(10k)",
      "getSignaturesForAddress(10k)",
      "getBlocks(5M)",
      "batch(500)"
    ]
  },
  {
    slug: "ethereum",
    name: "Ethereum",
    family: "evm",
    caip2: "eip155:1",
    chainId: 1,
    chainIdHex: "0x1",
    directPath: "/evm/ethereum",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "ETH",
    acceptedAssets: ["ETH", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_ETHEREUM",
    cliEnvVar: "ETHEREUM_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "base",
    name: "Base",
    family: "evm",
    caip2: "eip155:8453",
    chainId: 8453,
    chainIdHex: "0x2105",
    directPath: "/evm/base",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "ETH",
    acceptedAssets: ["ETH", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_BASE",
    cliEnvVar: "BASE_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "arbitrum",
    name: "Arbitrum One",
    family: "evm",
    caip2: "eip155:42161",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    directPath: "/evm/arbitrum",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "ETH",
    acceptedAssets: ["ETH", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_ARBITRUM",
    cliEnvVar: "ARBITRUM_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "optimism",
    name: "OP Mainnet",
    family: "evm",
    caip2: "eip155:10",
    chainId: 10,
    chainIdHex: "0xa",
    directPath: "/evm/optimism",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "ETH",
    acceptedAssets: ["ETH", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_OPTIMISM",
    cliEnvVar: "OPTIMISM_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "polygon",
    name: "Polygon PoS",
    family: "evm",
    caip2: "eip155:137",
    chainId: 137,
    chainIdHex: "0x89",
    directPath: "/evm/polygon",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "POL",
    acceptedAssets: ["POL", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_POLYGON",
    cliEnvVar: "POLYGON_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "avalanche",
    name: "Avalanche C-Chain",
    family: "evm",
    caip2: "eip155:43114",
    chainId: 43114,
    chainIdHex: "0xa86a",
    directPath: "/evm/avalanche",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "AVAX",
    acceptedAssets: ["AVAX", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_AVALANCHE",
    cliEnvVar: "AVALANCHE_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "bnb",
    name: "BNB Chain",
    family: "evm",
    caip2: "eip155:56",
    chainId: 56,
    chainIdHex: "0x38",
    directPath: "/evm/bnb",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "BNB",
    acceptedAssets: ["BNB", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_BNB",
    cliEnvVar: "BNB_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "monad",
    name: "Monad",
    family: "evm",
    caip2: "eip155:143",
    chainId: 143,
    chainIdHex: "0x8f",
    directPath: "/evm/monad",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "MON",
    acceptedAssets: ["MON", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_MONAD",
    cliEnvVar: "MONAD_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "sei",
    name: "Sei EVM",
    family: "evm",
    caip2: "eip155:1329",
    chainId: 1329,
    chainIdHex: "0x531",
    directPath: "/evm/sei",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "SEI",
    acceptedAssets: ["SEI", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_SEI",
    cliEnvVar: "SEI_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "xlayer",
    name: "X Layer",
    family: "evm",
    caip2: "eip155:196",
    chainId: 196,
    chainIdHex: "0xc4",
    directPath: "/evm/xlayer",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "OKB",
    acceptedAssets: ["OKB", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_XLAYER",
    cliEnvVar: "XLAYER_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "hyperevm",
    name: "HyperEVM",
    family: "evm",
    caip2: "eip155:999",
    chainId: 999,
    chainIdHex: "0x3e7",
    directPath: "/evm/hyperevm",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "HYPE",
    acceptedAssets: ["HYPE", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_HYPEREVM",
    cliEnvVar: "HYPEREVM_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "elysium",
    name: "Elysium",
    family: "evm",
    caip2: "eip155:99901",
    chainId: 99901,
    chainIdHex: "0x1863d",
    directPath: "/evm/elysium",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "ELS",
    acceptedAssets: ["ELS", "NOFLOWERS", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_ELYSIUM",
    cliEnvVar: "ELYSIUM_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  },
  {
    slug: "robinhood",
    name: "Robinhood Chain",
    family: "evm",
    caip2: "eip155:4663",
    chainId: 4663,
    chainIdHex: "0x1237",
    directPath: "/evm/robinhood",
    freeProbeMethod: "eth_chainId",
    defaultQuoteMethod: "eth_blockNumber",
    nativeAsset: "ETH",
    acceptedAssets: ["ETH", "USDC", "USDT", "USDG"],
    treasury: EVM_TREASURY,
    envVar: "HOLOSOL_RPC_ROBINHOOD",
    cliEnvVar: "ROBINHOOD_RPC_URL",
    uncappedMethods: ["eth_getLogs(500k)"]
  }
];

export const CHAINS = Object.freeze(
  Object.fromEntries(CHAIN_LIST.map((c) => [c.slug, Object.freeze(c)]))
);
export const ALL_CHAIN_SLUGS = Object.freeze(CHAIN_LIST.map((c) => c.slug));
export const EVM_CHAIN_SLUGS = Object.freeze(
  CHAIN_LIST.filter((c) => c.family === "evm").map((c) => c.slug)
);

export const CHAIN_ALIASES = Object.freeze({
  sol: "solana",
  "solana-mainnet": "solana",
  "solana-mainnet-beta": "solana",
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
  arb1: "arbitrum",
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
  "c-chain": "avalanche",
  "43114": "avalanche",
  "0xa86a": "avalanche",
  "eip155:43114": "avalanche",
  bsc: "bnb",
  binance: "bnb",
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
  okb: "xlayer",
  "196": "xlayer",
  "0xc4": "xlayer",
  "eip155:196": "xlayer",
  hyper: "hyperevm",
  hype: "hyperevm",
  "999": "hyperevm",
  "0x3e7": "hyperevm",
  "eip155:999": "hyperevm",
  els: "elysium",
  "99901": "elysium",
  "0x1863d": "elysium",
  "eip155:99901": "elysium",
  rh: "robinhood",
  "robinhood-chain": "robinhood",
  "4663": "robinhood",
  "0x1237": "robinhood",
  "eip155:4663": "robinhood"
});

const TOKEN_RE = /^[A-Za-z0-9._-]{8,256}$/;
const SOLANA_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,100}$/;
const EVM_TX_RE = /^0x[0-9a-fA-F]{64}$/;

export function resolveChain(input) {
  if (typeof input !== "string" && typeof input !== "number") {
    throw new Error(`Invalid chain identifier: ${String(input)}`);
  }
  const normalized = String(input).trim().toLowerCase();
  if (!normalized || normalized.includes("/") || normalized.includes("..")) {
    throw new Error(`Invalid chain identifier: ${String(input)}`);
  }
  const slug = CHAINS[normalized] ? normalized : CHAIN_ALIASES[normalized];
  if (!slug || !CHAINS[slug]) {
    throw new Error(
      `Unsupported chain "${input}". Supported (14): ${ALL_CHAIN_SLUGS.join(", ")}`
    );
  }
  return CHAINS[slug];
}

export function normalizeBaseUrl(raw = DEFAULT_BASE_URL) {
  const value = String(raw || DEFAULT_BASE_URL).trim();
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid base URL: ${value}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported base URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Base URL must not embed credentials");
  }
  const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  if (/[\s'"`$;|&<>\\]/.test(clean)) {
    throw new Error("Base URL contains unsafe characters");
  }
  return clean;
}

export function validateSessionToken(token) {
  if (typeof token !== "string") {
    throw new Error("Session token must be a string");
  }
  const trimmed = token.trim();
  if (!TOKEN_RE.test(trimmed) || trimmed.includes("..")) {
    throw new Error(
      "Invalid session token format (expected 8-256 chars of [A-Za-z0-9._-])"
    );
  }
  return trimmed;
}

export function validateTxHash(chainInput, txHash) {
  const chain = typeof chainInput === "string" ? resolveChain(chainInput) : chainInput;
  if (typeof txHash !== "string") {
    throw new Error("Transaction hash/signature must be a string");
  }
  const trimmed = txHash.trim();
  if (!trimmed || trimmed.includes("/") || trimmed.includes("..")) {
    throw new Error("Malformed transaction hash/signature");
  }
  if (chain.family === "solana") {
    if (!SOLANA_SIG_RE.test(trimmed)) {
      throw new Error(
        `Invalid Solana transaction signature (expected base58 64-100 chars): ${trimmed.slice(0, 20)}...`
      );
    }
    return trimmed;
  }
  if (!EVM_TX_RE.test(trimmed)) {
    throw new Error(
      `Invalid EVM transaction hash for ${chain.slug} (expected 0x + 64 hex chars): ${trimmed.slice(0, 20)}...`
    );
  }
  return trimmed;
}

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

export function maskToken(token) {
  if (!token || token.length <= 10) return "***";
  return `${token.slice(0, 4)}...${token.slice(-4)}`;
}

export function buildSessionUrl(chainInput, token, baseUrl = DEFAULT_BASE_URL) {
  const chain = typeof chainInput === "string" ? resolveChain(chainInput) : chainInput;
  const cleanToken = validateSessionToken(token);
  const cleanBase = normalizeBaseUrl(baseUrl);
  if (chain.family === "solana") {
    return `${cleanBase}/s/${cleanToken}`;
  }
  return `${cleanBase}/s/${cleanToken}/evm/${chain.slug}`;
}

export function buildSessionUrls(token, baseUrl = DEFAULT_BASE_URL) {
  const cleanToken = validateSessionToken(token);
  const cleanBase = normalizeBaseUrl(baseUrl);
  const urls = {};
  for (const chain of CHAIN_LIST) {
    urls[chain.slug] = buildSessionUrl(chain, cleanToken, cleanBase);
  }
  return urls;
}

export function buildDirectUrl(chainInput, baseUrl = DEFAULT_BASE_URL) {
  const chain = typeof chainInput === "string" ? resolveChain(chainInput) : chainInput;
  const cleanBase = normalizeBaseUrl(baseUrl);
  return `${cleanBase}${chain.directPath}`;
}

export function buildDirectUrls(baseUrl = DEFAULT_BASE_URL) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const urls = {};
  for (const chain of CHAIN_LIST) {
    urls[chain.slug] = `${cleanBase}${chain.directPath}`;
  }
  return urls;
}

export function buildEnvMap(token, options = {}) {
  const cleanToken = validateSessionToken(token);
  const cleanBase = normalizeBaseUrl(options.baseUrl || DEFAULT_BASE_URL);
  const activeChain = resolveChain(options.activeChain || "solana");
  const defaultEvmChain = options.defaultEvmChain
    ? resolveChain(options.defaultEvmChain)
    : activeChain.family === "evm"
      ? activeChain
      : CHAINS.base;
  if (defaultEvmChain.family !== "evm") {
    throw new Error(`defaultEvmChain must be an EVM chain, got "${defaultEvmChain.slug}"`);
  }

  const urls = buildSessionUrls(cleanToken, cleanBase);
  const activeEvmUrl = urls[defaultEvmChain.slug];
  const activeUrl = urls[activeChain.slug];

  const env = {
    HOLOSOL_BASE_URL: cleanBase,
    HOLOSOL_SESSION_TOKEN: cleanToken,
    HOLOSOL_ACTIVE_CHAIN: activeChain.slug,
    HOLOSOL_ACTIVE_EVM_CHAIN: defaultEvmChain.slug,
    RPC_URL: activeUrl,
    SOLANA_RPC_URL: urls.solana,
    HOLOSOL_SOLANA_RPC_URL: urls.solana,
    HOLOSOL_SOLANA_WS_URL: SOLANA_WS_URL,
    HOLOSOL_SOLANA_GRPC_URL: SOLANA_GRPC_URL,
    ETH_RPC_URL: activeEvmUrl,
    FOUNDRY_ETH_RPC_URL: activeEvmUrl,
    ANVIL_FORK_URL: activeEvmUrl
  };

  for (const chain of CHAIN_LIST) {
    env[chain.envVar] = urls[chain.slug];
    if (chain.cliEnvVar && chain.cliEnvVar !== "SOLANA_RPC_URL") {
      env[chain.cliEnvVar] = urls[chain.slug];
    }
  }

  return env;
}

export function formatShellExports(token, options = {}) {
  const env = buildEnvMap(token, options);
  return Object.entries(env)
    .map(([key, val]) => `export ${key}=${shellQuote(val)}`)
    .join("\n");
}

export function formatDotenv(token, options = {}) {
  const env = buildEnvMap(token, options);
  return Object.entries(env)
    .map(([key, val]) => `${key}=${val}`)
    .join("\n");
}

export function formatFoundryToml(token, options = {}) {
  const urls = buildSessionUrls(token, options.baseUrl || DEFAULT_BASE_URL);
  const lines = ["[rpc_endpoints]"];
  for (const slug of EVM_CHAIN_SLUGS) {
    lines.push(`${slug} = "${urls[slug]}"`);
  }
  return lines.join("\n");
}

export function extractTokenFromResponse(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Empty or non-JSON response from /x402/claim");
  }
  const directCandidates = [
    payload.token,
    payload.sessionToken,
    payload.session_token,
    payload.session?.token,
    payload.session?.sessionToken,
    payload.data?.token,
    payload.data?.sessionToken
  ];
  for (const candidate of directCandidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return validateSessionToken(candidate);
    }
  }
  const urlCandidates = [
    payload.sessionUrl,
    payload.session_url,
    payload.solanaUrl,
    payload.url,
    payload.rpcUrl,
    payload.urls?.solana,
    payload.endpoints?.solana,
    payload.session?.url
  ];
  for (const candidate of urlCandidates) {
    if (typeof candidate === "string") {
      const match = candidate.match(/\/s\/([A-Za-z0-9._-]+)(?:\/|$|\?)/);
      if (match?.[1]) {
        return validateSessionToken(match[1]);
      }
    }
  }
  throw new Error("Could not extract session token from /x402/claim response");
}

export function parsePaymentRequiredHeader(headerValue) {
  if (!headerValue || typeof headerValue !== "string") {
    return null;
  }
  const byteLength = Buffer.byteLength(headerValue, "utf8");
  const trimmed = headerValue.trim();
  let decoded;
  try {
    const raw = Buffer.from(trimmed, "base64").toString("utf8");
    decoded = JSON.parse(raw);
  } catch {
    try {
      decoded = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Failed to decode PAYMENT-REQUIRED header: ${err.message}`);
    }
  }
  return {
    byteLength,
    withinNodeLimit: byteLength <= MAX_PAYMENT_REQUIRED_BYTES,
    decoded
  };
}

export function decodePaymentResponseHeader(headerValue) {
  if (!headerValue || typeof headerValue !== "string") {
    return null;
  }
  const trimmed = headerValue.trim();
  try {
    return JSON.parse(Buffer.from(trimmed, "base64").toString("utf8"));
  } catch {
    try {
      return JSON.parse(trimmed);
    } catch {
      return { raw: trimmed };
    }
  }
}

export function selectPreferredAccept(accepts = [], preferredFacilitator = null) {
  if (!Array.isArray(accepts) || accepts.length === 0) {
    return null;
  }
  if (preferredFacilitator) {
    const needle = preferredFacilitator.toLowerCase();
    const matched = accepts.find((a) =>
      String(a?.extra?.facilitator || "")
        .toLowerCase()
        .includes(needle)
    );
    if (matched) return matched;
  }
  // Prefer 0-SOL-gas Solana USDC facilitator rails (feePayer present), then EVM exact USDC
  const zeroGasSolana = accepts.find(
    (a) =>
      a?.scheme === "exact" &&
      String(a?.network || "").startsWith("solana:") &&
      a?.extra?.feePayer
  );
  if (zeroGasSolana) return zeroGasSolana;

  const exactRail = accepts.find((a) => a?.scheme === "exact");
  return exactRail || accepts[0];
}

export async function claimSession({
  chain,
  txHash,
  baseUrl = DEFAULT_BASE_URL,
  defaultEvmChain,
  fetchImpl = globalThis.fetch
}) {
  const resolved = resolveChain(chain);
  const validHash = validateTxHash(resolved, txHash);
  const cleanBase = normalizeBaseUrl(baseUrl);
  const endpoint = `${cleanBase}/x402/claim`;

  const body =
    resolved.family === "solana"
      ? { chain: resolved.slug, txSig: validHash, txHash: validHash }
      : { chain: resolved.slug, txHash: validHash, txSig: validHash };

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "holosol-cli-kit/1.0"
    },
    body: JSON.stringify(body)
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const detail =
      json?.error?.message ||
      (typeof json?.error === "string" ? json.error : null) ||
      json?.message ||
      text.slice(0, 200) ||
      `HTTP ${res.status}`;
    const err = new Error(`Claim failed (HTTP ${res.status}): ${detail}`);
    err.status = res.status;
    err.response = json || text;
    throw err;
  }

  const token = extractTokenFromResponse(json);
  const urls = buildSessionUrls(token, cleanBase);
  const env = buildEnvMap(token, {
    baseUrl: cleanBase,
    activeChain: resolved.slug,
    defaultEvmChain
  });

  return {
    token,
    activeChain: resolved.slug,
    baseUrl: cleanBase,
    credits: json?.credits ?? json?.creditsAdded ?? json?.balanceCredits ?? null,
    usdValue: json?.usdValue ?? json?.amountUsd ?? null,
    asset: json?.asset ?? json?.symbol ?? null,
    expiresAt: json?.expiresAt ?? null,
    urls,
    directUrls: buildDirectUrls(cleanBase),
    env,
    raw: json
  };
}

export async function probeX402({
  chain = "solana",
  method,
  params = [],
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch
}) {
  const resolved = resolveChain(chain);
  const rpcMethod = method || resolved.defaultQuoteMethod;
  const endpoint = buildDirectUrl(resolved, baseUrl);

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Holosol-Force-402": "1",
      "User-Agent": "holosol-cli-kit/1.0"
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: rpcMethod,
      params
    })
  });

  const headerVal =
    res.headers.get("payment-required") || res.headers.get("x-payment-required");
  const parsedHeader = parsePaymentRequiredHeader(headerVal);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  const requirement = parsedHeader?.decoded || body;
  const accepts = Array.isArray(requirement?.accepts)
    ? requirement.accepts
    : Array.isArray(body?.accepts)
      ? body.accepts
      : [];

  return {
    status: res.status,
    chain: resolved.slug,
    endpoint,
    method: rpcMethod,
    x402Version: requirement?.x402Version ?? body?.x402Version ?? null,
    paymentRequiredBytes: parsedHeader?.byteLength ?? null,
    withinNodeLimit: parsedHeader?.withinNodeLimit ?? null,
    acceptsCount: accepts.length,
    recommendedRail: selectPreferredAccept(accepts),
    accepts,
    zeroSdk: {
      claimEndpoint: `${normalizeBaseUrl(baseUrl)}/x402/claim`,
      sessionUrlTemplate:
        resolved.family === "solana"
          ? `${normalizeBaseUrl(baseUrl)}/s/<token>`
          : `${normalizeBaseUrl(baseUrl)}/s/<token>/evm/${resolved.slug}`,
      treasury: resolved.treasury,
      acceptedAssets: resolved.acceptedAssets
    },
    resource: requirement?.resource ?? body?.resource ?? null
  };
}

export async function callRpcX402({
  chain = "solana",
  method,
  params = [],
  baseUrl = DEFAULT_BASE_URL,
  sessionToken,
  paymentSignature,
  paymentSigner,
  preferredFacilitator,
  fetchImpl = globalThis.fetch
}) {
  const resolved = resolveChain(chain);
  if (!method || typeof method !== "string") {
    throw new Error("JSON-RPC method is required");
  }
  const rpcPayload = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method,
    params
  });

  // Path 1: Zero-SDK plain session URL (/s/<token> or /s/<token>/evm/<chain>)
  if (sessionToken) {
    const url = buildSessionUrl(resolved, sessionToken, baseUrl);
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "holosol-cli-kit/1.0"
      },
      body: rpcPayload
    });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    return {
      mode: "zero-sdk-session",
      status: res.status,
      chain: resolved.slug,
      endpoint: url,
      creditsRemaining: res.headers.get("x-holosol-credits-remaining"),
      body
    };
  }

  // Path 2: x402 v2 direct endpoint with optional 402 -> sign -> retry
  const endpoint = buildDirectUrl(resolved, baseUrl);
  const firstRes = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "holosol-cli-kit/1.0"
    },
    body: rpcPayload
  });

  const firstText = await firstRes.text();
  let firstBody = null;
  try {
    firstBody = firstText ? JSON.parse(firstText) : null;
  } catch {
    firstBody = { raw: firstText };
  }

  if (firstRes.status !== 402) {
    return {
      mode: "direct-free-or-trial",
      status: firstRes.status,
      chain: resolved.slug,
      endpoint,
      trialRemaining: firstRes.headers.get("x-holosol-trial-remaining"),
      body: firstBody
    };
  }

  const headerVal =
    firstRes.headers.get("payment-required") ||
    firstRes.headers.get("x-payment-required");
  const parsedHeader = parsePaymentRequiredHeader(headerVal);
  const requirement = parsedHeader?.decoded || firstBody;
  const accepts = requirement?.accepts || firstBody?.accepts || [];
  const selectedRail = selectPreferredAccept(accepts, preferredFacilitator);

  let sigHeader = paymentSignature || null;
  if (!sigHeader && typeof paymentSigner === "function") {
    sigHeader = await paymentSigner({
      chain: resolved,
      endpoint,
      requirement,
      selectedRail,
      method,
      params
    });
  }

  if (!sigHeader) {
    return {
      mode: "x402-challenge",
      status: 402,
      chain: resolved.slug,
      endpoint,
      x402Version: requirement?.x402Version ?? 2,
      paymentRequiredBytes: parsedHeader?.byteLength ?? null,
      selectedRail,
      body: firstBody
    };
  }

  const retryRes = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "holosol-cli-kit/1.0",
      "PAYMENT-SIGNATURE": sigHeader
    },
    body: rpcPayload
  });

  const retryText = await retryRes.text();
  let retryBody = null;
  try {
    retryBody = retryText ? JSON.parse(retryText) : null;
  } catch {
    retryBody = { raw: retryText };
  }

  const paymentResponse = decodePaymentResponseHeader(
    retryRes.headers.get("payment-response") ||
      retryRes.headers.get("x-payment-response")
  );
  const returnedSessionToken =
    paymentResponse?.sessionToken ||
    retryRes.headers.get("x-holosol-session") ||
    null;

  return {
    mode: "x402-v2-paid",
    status: retryRes.status,
    chain: resolved.slug,
    endpoint,
    selectedRail,
    paymentResponse,
    sessionToken: returnedSessionToken,
    body: retryBody
  };
}

export async function probeFreeEndpoints({
  chain,
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch
}) {
  const targets = chain ? [resolveChain(chain)] : CHAIN_LIST;
  const results = await Promise.all(
    targets.map(async (c) => {
      const endpoint = buildDirectUrl(c, baseUrl);
      const t0 = Date.now();
      try {
        const res = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": "holosol-cli-kit/1.0"
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: c.freeProbeMethod,
            params: []
          })
        });
        const latencyMs = Date.now() - t0;
        const json = await res.json().catch(() => null);
        return {
          chain: c.slug,
          status: res.status,
          ok: res.ok && json && !json.error,
          method: c.freeProbeMethod,
          result: json?.result ?? null,
          latencyMs
        };
      } catch (err) {
        return {
          chain: c.slug,
          status: 0,
          ok: false,
          method: c.freeProbeMethod,
          error: err.message,
          latencyMs: Date.now() - t0
        };
      }
    })
  );
  return results;
}

function saveSessionFile(filePath, token, baseUrl, activeChain) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const payload = JSON.stringify(
    {
      token,
      baseUrl,
      activeChain,
      savedAt: new Date().toISOString()
    },
    null,
    2
  );
  fs.writeFileSync(filePath, `${payload}\n`, { mode: 0o600 });
}

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === "-q") {
      flags.quiet = true;
    } else if (arg === "-h") {
      flags.help = true;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printHelp() {
  process.stdout.write(`holosol-claim: Holosol SuperRPC 14-chain Zero-SDK & x402 v2 CLI

Usage:
  holosol-claim claim <chain> <txHash> [--format sh|json|dotenv|foundry|urls] [--default-evm <chain>] [--base-url <url>] [--session-file <path>] [-q]
  holosol-claim env <token> [--chain <chain>] [--default-evm <chain>] [--format sh|json|dotenv|foundry|urls] [--base-url <url>]
  holosol-claim foundry-toml <token> [--base-url <url>]
  holosol-claim x402-quote <chain> [method] [--params <json>] [--base-url <url>]
  holosol-claim x402-rpc <chain> <method> [paramsJson] [--session <token>] [--payment-signature <b64>] [--payment-cmd <cmd>] [--facilitator <name>] [--base-url <url>]
  holosol-claim probe [chain] [--base-url <url>]
  holosol-claim deposit-info [chain]
  holosol-claim chains [--format table|json]

Supported chains (14):
  ${ALL_CHAIN_SLUGS.join(", ")}

Examples:
  eval "$(holosol-env claim solana <txSig>)"
  eval "$(holosol-env claim base 0x<txHash>)"
  holosol-claim x402-quote base eth_getLogs
  holosol-claim probe
`);
}

function renderFormattedOutput(token, options) {
  const format = String(options.format || "sh").toLowerCase();
  if (format === "sh" || format === "shell" || format === "export") {
    return formatShellExports(token, options);
  }
  if (format === "dotenv" || format === "env") {
    return formatDotenv(token, options);
  }
  if (format === "foundry" || format === "toml") {
    return formatFoundryToml(token, options);
  }
  if (format === "urls") {
    const urls = buildSessionUrls(token, options.baseUrl || DEFAULT_BASE_URL);
    return Object.entries(urls)
      .map(([slug, url]) => `${slug}\t${url}`)
      .join("\n");
  }
  if (format === "json") {
    const env = buildEnvMap(token, options);
    const urls = buildSessionUrls(token, options.baseUrl || DEFAULT_BASE_URL);
    return JSON.stringify(
      {
        token,
        activeChain: resolveChain(options.activeChain || "solana").slug,
        baseUrl: normalizeBaseUrl(options.baseUrl || DEFAULT_BASE_URL),
        credits: options.credits ?? null,
        usdValue: options.usdValue ?? null,
        asset: options.asset ?? null,
        urls,
        env
      },
      null,
      2
    );
  }
  throw new Error(
    `Unknown --format "${format}". Expected: sh, json, dotenv, foundry, urls`
  );
}

export async function runCli(argv = process.argv.slice(2)) {
  const { positional, flags } = parseCliArgs(argv);
  const cmd = positional[0];
  const baseUrl =
    flags["base-url"] || process.env.HOLOSOL_BASE_URL || DEFAULT_BASE_URL;

  if (!cmd || flags.help || cmd === "help") {
    printHelp();
    return 0;
  }

  if (cmd === "claim") {
    const [, chainArg, txHashArg] = positional;
    if (!chainArg || !txHashArg) {
      throw new Error("Usage: holosol-claim claim <chain> <txHash>");
    }
    const result = await claimSession({
      chain: chainArg,
      txHash: txHashArg,
      baseUrl,
      defaultEvmChain: flags["default-evm"]
    });
    const sessionFile =
      typeof flags["session-file"] === "string"
        ? flags["session-file"]
        : process.env.HOLOSOL_SESSION_FILE || null;
    if (sessionFile) {
      saveSessionFile(sessionFile, result.token, result.baseUrl, result.activeChain);
    }
    const out = renderFormattedOutput(result.token, {
      format: flags.format || "sh",
      baseUrl: result.baseUrl,
      activeChain: result.activeChain,
      defaultEvmChain: flags["default-evm"],
      credits: result.credits,
      usdValue: result.usdValue,
      asset: result.asset
    });
    process.stdout.write(`${out}\n`);
    if (!flags.quiet && (flags.format || "sh") === "sh") {
      const creditNote =
        result.credits != null ? ` credits=${result.credits}` : "";
      process.stderr.write(
        `[holosol] claimed ${result.activeChain} session=${maskToken(result.token)}${creditNote} (14 chains exported)\n`
      );
    }
    return 0;
  }

  if (cmd === "env" || cmd === "use") {
    const tokenArg = positional[1] || process.env.HOLOSOL_SESSION_TOKEN;
    if (!tokenArg) {
      throw new Error("Usage: holosol-claim env <token> [--chain <chain>]");
    }
    const activeChain =
      flags.chain || positional[2] || process.env.HOLOSOL_ACTIVE_CHAIN || "solana";
    const out = renderFormattedOutput(tokenArg, {
      format: flags.format || "sh",
      baseUrl,
      activeChain,
      defaultEvmChain: flags["default-evm"]
    });
    process.stdout.write(`${out}\n`);
    return 0;
  }

  if (cmd === "foundry-toml") {
    const tokenArg = positional[1] || process.env.HOLOSOL_SESSION_TOKEN;
    if (!tokenArg) {
      throw new Error("Usage: holosol-claim foundry-toml <token>");
    }
    process.stdout.write(`${formatFoundryToml(tokenArg, { baseUrl })}\n`);
    return 0;
  }

  if (cmd === "chains") {
    const cleanBase = normalizeBaseUrl(baseUrl);
    if (flags.format === "json") {
      const data = CHAIN_LIST.map((c) => ({
        ...c,
        directEndpoint: `${cleanBase}${c.directPath}`,
        sessionTemplate:
          c.family === "solana"
            ? `${cleanBase}/s/<token>`
            : `${cleanBase}/s/<token>/evm/${c.slug}`
      }));
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
      return 0;
    }
    const header = "CHAIN       FAMILY  CHAIN_ID  ENV_VAR                SESSION_TEMPLATE";
    const rows = CHAIN_LIST.map((c) => {
      const cid = c.chainId == null ? "mainnet" : String(c.chainId);
      const tpl =
        c.family === "solana"
          ? `${cleanBase}/s/<token>`
          : `${cleanBase}/s/<token>/evm/${c.slug}`;
      return `${c.slug.padEnd(11)} ${c.family.padEnd(7)} ${cid.padEnd(9)} ${c.envVar.padEnd(22)} ${tpl}`;
    });
    process.stdout.write(`${[header, ...rows].join("\n")}\n`);
    return 0;
  }

  if (cmd === "deposit-info") {
    const targets = positional[1] ? [resolveChain(positional[1])] : CHAIN_LIST;
    const cleanBase = normalizeBaseUrl(baseUrl);
    const info = {
      claimEndpoint: `${cleanBase}/x402/claim`,
      solana: {
        treasury: SOLANA_TREASURY,
        assets: {
          SOL: SOLANA_TREASURY,
          USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", ata: SOLANA_USDC_ATA },
          USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", ata: SOLANA_USDT_ATA },
          USDG: { mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", ata: SOLANA_USDG_ATA }
        }
      },
      evm: {
        treasury: EVM_TREASURY,
        chains: targets
          .filter((c) => c.family === "evm")
          .map((c) => ({
            chain: c.slug,
            chainId: c.chainId,
            acceptedAssets: c.acceptedAssets
          }))
      },
      oneLiner: 'eval "$(holosol-env claim <chain> <txHash>)"'
    };
    process.stdout.write(`${JSON.stringify(info, null, 2)}\n`);
    return 0;
  }

  if (cmd === "x402-quote") {
    const chainArg = positional[1] || "solana";
    const methodArg = positional[2];
    const params = flags.params ? JSON.parse(String(flags.params)) : [];
    const quote = await probeX402({
      chain: chainArg,
      method: methodArg,
      params,
      baseUrl
    });
    process.stdout.write(`${JSON.stringify(quote, null, 2)}\n`);
    return 0;
  }

  if (cmd === "x402-rpc") {
    const [, chainArg, methodArg, paramsArg] = positional;
    if (!chainArg || !methodArg) {
      throw new Error(
        "Usage: holosol-claim x402-rpc <chain> <method> [paramsJson] [--session <token>] [--payment-signature <b64>] [--payment-cmd <cmd>]"
      );
    }
    const params = paramsArg ? JSON.parse(paramsArg) : [];
    const sessionToken =
      typeof flags.session === "string"
        ? flags.session
        : flags["force-x402"]
          ? null
          : process.env.HOLOSOL_SESSION_TOKEN || null;

    let paymentSigner = null;
    if (typeof flags["payment-cmd"] === "string" && flags["payment-cmd"].trim()) {
      const cmdStr = flags["payment-cmd"].trim();
      paymentSigner = async (ctx) => {
        const proc = spawnSync(cmdStr, {
          shell: true,
          input: JSON.stringify({
            chain: ctx.chain.slug,
            endpoint: ctx.endpoint,
            requirement: ctx.requirement,
            selectedRail: ctx.selectedRail
          }),
          encoding: "utf8",
          timeout: 30000
        });
        if (proc.status !== 0) {
          throw new Error(
            `External --payment-cmd exited with code ${proc.status}: ${(proc.stderr || "").trim()}`
          );
        }
        const sig = (proc.stdout || "").trim();
        if (!sig) {
          throw new Error("External --payment-cmd produced empty stdout");
        }
        return sig;
      };
    }

    const res = await callRpcX402({
      chain: chainArg,
      method: methodArg,
      params,
      baseUrl,
      sessionToken,
      paymentSignature:
        typeof flags["payment-signature"] === "string"
          ? flags["payment-signature"]
          : null,
      paymentSigner,
      preferredFacilitator:
        typeof flags.facilitator === "string" ? flags.facilitator : null
    });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    return res.status >= 200 && res.status < 300 ? 0 : 1;
  }

  if (cmd === "probe") {
    const chainArg = positional[1] || null;
    const results = await probeFreeEndpoints({ chain: chainArg, baseUrl });
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    return results.every((r) => r.ok) ? 0 : 1;
  }

  throw new Error(`Unknown command "${cmd}". Run "holosol-claim --help" for usage.`);
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;

if (isMain) {
  runCli().then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`[holosol-claim] error: ${err.message}\n`);
      process.exit(1);
    }
  );
}
