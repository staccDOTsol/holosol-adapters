/**
 * Holosol SuperRPC methods for sendaifun/solana-agent-kit:
 *  - 10k `getMultipleAccounts` (100x limit, exact-order auto-chunked)
 *  - Zero-SDK `POST /x402/claim` -> `/s/<token>` & `/s/<token>/evm/<chain>` (all 14 chains)
 *  - 14-chain JSON-RPC 2.0 (Solana + 13 EVM chains incl. Robinhood 4663, 500k eth_getLogs, 500-item batch)
 *  - Live dynamic break-even pricing & discovery manifests
 */

import {
  HOLOSOL_BASE_URL,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_CHAINS,
  HOLOSOL_CLAIM_PATH,
  HOLOSOL_MAX_GMA_KEYS,
  HOLOSOL_MAX_JSONRPC_BATCH,
  HOLOSOL_PRICING_PATH,
  HOLOSOL_TREASURIES,
  HOLOSOL_WELL_KNOWN_X402_PATH,
  isValidBase58Pubkey,
  isValidEvmTxHash,
  isValidSolanaSignature,
  resolveHolosolChain,
} from "./constants.mjs";
import {
  buildAllSessionUrls,
  extractHolosolTelemetry,
  getHolosolRpcUrl,
  getHolosolSessionUrl,
  normalizeBaseUrl,
  redactSecrets,
} from "./x402.mjs";

function resolveEndpoint(ctx, chain, { useSessionUrl = true } = {}) {
  const token = ctx.getSessionToken?.();
  if (useSessionUrl && token) {
    return {
      url: getHolosolSessionUrl(chain, token, ctx.holosolBaseUrl),
      usedZeroSdkSession: true,
    };
  }
  return {
    url: getHolosolRpcUrl(chain, ctx.holosolBaseUrl),
    usedZeroSdkSession: false,
  };
}

/**
 * Claims a Zero-SDK plain-URL session via `POST /x402/claim` across any of the 14 Holosol chains.
 *
 * Accepts native gas tokens (SOL/ETH/POL/AVAX/BNB/MON/SEI/OKB/HYPE/ELS) or stablecoins
 * (USDC/USDT/USDG, plus NOFLOWERS on Elysium) sent to Holosol's treasury.
 * Returns a universal session token and all 14 plain drop-in URLs (`/s/<token>` + `/s/<token>/evm/<chain>`).
 */
export async function claimHolosolSession(
  ctx,
  { chain = "solana", txHash, txSig, persistSession = true } = {}
) {
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(
      `Unsupported chain '${chain}' for /x402/claim. Supported (${HOLOSOL_CHAIN_SLUGS.length}): ${HOLOSOL_CHAIN_SLUGS.join(", ")}`
    );
  }

  const rawTx = String(txHash ?? txSig ?? "").trim();
  if (!rawTx) {
    throw new Error("txSig (Solana) or txHash (EVM 0x...) is required to claim a Holosol session");
  }

  if (resolved.kind === "solana") {
    if (!isValidSolanaSignature(rawTx)) {
      throw new Error("Invalid Solana transaction signature format for /x402/claim");
    }
  } else if (!isValidEvmTxHash(rawTx)) {
    throw new Error(`Invalid EVM transaction hash format (expected 0x + 64 hex chars) for chain '${resolved.slug}'`);
  }

  const claimUrl = `${normalizeBaseUrl(ctx.holosolBaseUrl)}${HOLOSOL_CLAIM_PATH}`;
  const body =
    resolved.kind === "solana"
      ? { chain: "solana", txSig: rawTx, txHash: rawTx }
      : { chain: resolved.slug, txHash: rawTx, txSig: rawTx };

  const resp = await ctx.rawFetch(claimUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
  });

  const text = await resp.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!resp.ok) {
    const errMsg = parsed?.error?.message ?? parsed?.error ?? parsed?.message ?? `HTTP ${resp.status}`;
    const err = new Error(`Holosol /x402/claim failed (${resp.status}): ${redactSecrets(errMsg)}`);
    err.status = resp.status;
    err.response = parsed;
    throw err;
  }

  const sessionToken =
    parsed?.sessionToken ?? parsed?.token ?? parsed?.session?.token ?? null;
  if (!sessionToken || typeof sessionToken !== "string") {
    throw new Error("Holosol /x402/claim response did not include a sessionToken");
  }

  if (persistSession && typeof ctx.setSessionToken === "function") {
    ctx.setSessionToken(sessionToken);
  }

  const derivedUrls = buildAllSessionUrls(sessionToken, ctx.holosolBaseUrl);
  const solanaUrl = parsed?.solanaUrl ?? parsed?.rpcUrl ?? derivedUrls.solanaUrl;
  const evmUrls = { ...derivedUrls.evmUrls, ...(parsed?.evmUrls ?? {}) };

  return {
    ok: true,
    chain: resolved.slug,
    caip2: resolved.caip2,
    sessionToken,
    solanaUrl,
    evmUrls,
    allUrls: { solana: solanaUrl, ...evmUrls },
    credits: parsed?.credits ?? parsed?.creditsGranted ?? parsed?.creditsRemaining ?? null,
    usdValue: parsed?.usdValue ?? parsed?.amountUsd ?? null,
    asset: parsed?.asset ?? parsed?.symbol ?? null,
    reused: Boolean(parsed?.reused),
    treasury: resolved.kind === "solana" ? HOLOSOL_TREASURIES.solana : HOLOSOL_TREASURIES.evm,
  };
}

/**
 * Executes a JSON-RPC 2.0 request (single or batch up to 500 items) on any of the 14 Holosol chains.
 * Automatically uses the Zero-SDK `/s/<token>` plain URL if a session token is active,
 * otherwise routes through `/rpc` or `/evm/<chain>` with x402 v2 auto-payment.
 */
export async function holosolRpcCall(
  ctx,
  { chain = "solana", method, params = [], batch = null, id = 1, useSessionUrl = true } = {}
) {
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(
      `Unknown Holosol chain '${chain}'. Supported (${HOLOSOL_CHAIN_SLUGS.length}): ${HOLOSOL_CHAIN_SLUGS.join(", ")}`
    );
  }

  let payload;
  if (Array.isArray(batch)) {
    if (batch.length === 0 || batch.length > HOLOSOL_MAX_JSONRPC_BATCH) {
      throw new Error(`JSON-RPC batch length must be between 1 and ${HOLOSOL_MAX_JSONRPC_BATCH}`);
    }
    payload = batch.map((item, idx) => ({
      jsonrpc: "2.0",
      id: item.id ?? idx + 1,
      method: item.method,
      params: item.params ?? [],
    }));
  } else {
    if (!method || typeof method !== "string") {
      throw new Error("JSON-RPC method is required");
    }
    payload = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };
  }

  const { url, usedZeroSdkSession } = resolveEndpoint(ctx, resolved.slug, { useSessionUrl });
  const resp = await ctx.fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  const telemetry = extractHolosolTelemetry(resp);
  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Holosol RPC (${resolved.slug}) returned non-JSON HTTP ${resp.status}`);
  }

  if (!resp.ok) {
    const msg = json?.error?.message ?? json?.error ?? `HTTP ${resp.status}`;
    const err = new Error(`Holosol RPC (${resolved.slug}) HTTP ${resp.status}: ${redactSecrets(msg)}`);
    err.status = resp.status;
    err.rpcError = json?.error ?? null;
    err.telemetry = telemetry;
    throw err;
  }

  if (!Array.isArray(json) && json?.error) {
    const err = new Error(
      `JSON-RPC error (${json.error.code ?? "unknown"}): ${redactSecrets(json.error.message ?? "RPC error")}`
    );
    err.code = json.error.code;
    err.rpcError = json.error;
    err.telemetry = telemetry;
    throw err;
  }

  return {
    chain: resolved.slug,
    caip2: resolved.caip2,
    url: usedZeroSdkSession ? redactSecrets(url) : url,
    usedZeroSdkSession,
    result: Array.isArray(json) ? json : json.result,
    raw: json,
    telemetry,
  };
}

/**
 * Fetches up to 10,000 Solana accounts in a single `getMultipleAccounts` call (100x standard limit).
 * Holosol auto-chunks <= 100 keys server-side and returns exact-order merged results.
 * Optional `clientChunkSize` allows splitting into sequential client-side batches if desired.
 */
export async function getMultipleAccounts10k(
  ctx,
  pubkeys,
  {
    encoding = "base64",
    commitment = "confirmed",
    dataSlice = undefined,
    minContextSlot = undefined,
    clientChunkSize = null,
    useSessionUrl = true,
  } = {}
) {
  if (!Array.isArray(pubkeys) || pubkeys.length === 0) {
    throw new Error("pubkeys must be a non-empty array of base58 Solana public keys");
  }
  if (pubkeys.length > HOLOSOL_MAX_GMA_KEYS) {
    throw new Error(
      `getMultipleAccounts supports up to ${HOLOSOL_MAX_GMA_KEYS} keys on Holosol (received ${pubkeys.length})`
    );
  }

  const normalized = [];
  for (let i = 0; i < pubkeys.length; i++) {
    const key =
      typeof pubkeys[i] === "string"
        ? pubkeys[i].trim()
        : typeof pubkeys[i]?.toBase58 === "function"
          ? pubkeys[i].toBase58()
          : "";
    if (!isValidBase58Pubkey(key)) {
      throw new Error(`Invalid base58 Solana public key at index ${i}`);
    }
    normalized.push(key);
  }

  const config = { encoding, commitment };
  if (dataSlice) config.dataSlice = dataSlice;
  if (minContextSlot !== undefined) config.minContextSlot = minContextSlot;

  const effectiveChunk =
    clientChunkSize && Number.isInteger(clientChunkSize) && clientChunkSize > 0
      ? Math.min(clientChunkSize, HOLOSOL_MAX_GMA_KEYS)
      : HOLOSOL_MAX_GMA_KEYS;

  const chunks = [];
  for (let i = 0; i < normalized.length; i += effectiveChunk) {
    chunks.push(normalized.slice(i, i + effectiveChunk));
  }

  let latestContext = null;
  const mergedValues = [];
  let lastMeta = null;

  for (let i = 0; i < chunks.length; i++) {
    const res = await holosolRpcCall(ctx, {
      chain: "solana",
      method: "getMultipleAccounts",
      params: [chunks[i], config],
      id: i + 1,
      useSessionUrl,
    });
    lastMeta = res;
    const val = res.result?.value;
    if (!Array.isArray(val) || val.length !== chunks[i].length) {
      throw new Error(
        `Unexpected getMultipleAccounts response length (expected ${chunks[i].length}, got ${Array.isArray(val) ? val.length : typeof val})`
      );
    }
    latestContext = res.result?.context ?? latestContext;
    for (const acct of val) mergedValues.push(acct);
  }

  let nonNullCount = 0;
  for (const acct of mergedValues) {
    if (acct !== null && acct !== undefined) nonNullCount++;
  }

  return {
    chain: "solana",
    encoding,
    commitment,
    context: latestContext,
    value: mergedValues,
    count: mergedValues.length,
    nonNullCount,
    chunksRequested: chunks.length,
    usedZeroSdkSession: Boolean(lastMeta?.usedZeroSdkSession),
    url: lastMeta?.url ?? getHolosolRpcUrl("solana", ctx.holosolBaseUrl),
    telemetry: lastMeta?.telemetry ?? null,
  };
}

/**
 * Convenience wrapper for 500k-block `eth_getLogs` across all 13 Holosol EVM chains
 * (including Robinhood Chain 4663).
 */
export async function holosolGetLogs500k(ctx, { chain, filter, useSessionUrl = true } = {}) {
  const resolved = resolveHolosolChain(chain);
  if (!resolved || resolved.kind !== "evm") {
    throw new Error(`holosolGetLogs500k requires an EVM chain slug (got '${chain}')`);
  }
  if (!filter || typeof filter !== "object") {
    throw new Error("eth_getLogs filter object is required");
  }
  return holosolRpcCall(ctx, {
    chain: resolved.slug,
    method: "eth_getLogs",
    params: [filter],
    useSessionUrl,
  });
}

/**
 * Fetches live Holosol dynamic break-even pricing (`/x402/pricing`).
 */
export async function holosolGetPricing(ctx) {
  const url = `${normalizeBaseUrl(ctx.holosolBaseUrl)}${HOLOSOL_PRICING_PATH}`;
  const resp = await ctx.rawFetch(url, { headers: { accept: "application/json" } });
  if (!resp.ok) {
    throw new Error(`Holosol pricing fetch failed: HTTP ${resp.status}`);
  }
  const pricing = await resp.json();
  return {
    pricing,
    chains: Object.values(HOLOSOL_CHAINS),
    chainCount: HOLOSOL_CHAIN_SLUGS.length,
    claimEndpoint: `${normalizeBaseUrl(ctx.holosolBaseUrl)}${HOLOSOL_CLAIM_PATH}`,
    treasuries: HOLOSOL_TREASURIES,
  };
}

/**
 * Fetches the Holosol x402 discovery manifest (`/.well-known/x402.json`).
 */
export async function holosolGetDiscovery(ctx) {
  const url = `${normalizeBaseUrl(ctx.holosolBaseUrl)}${HOLOSOL_WELL_KNOWN_X402_PATH}`;
  const resp = await ctx.rawFetch(url, { headers: { accept: "application/json" } });
  if (!resp.ok) {
    throw new Error(`Holosol discovery fetch failed: HTTP ${resp.status}`);
  }
  return resp.json();
}
