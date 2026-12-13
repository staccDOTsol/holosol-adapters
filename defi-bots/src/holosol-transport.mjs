/**
 * Holosol SuperRPC Transport supporting BOTH:
 *   1. Zero-SDK Plain-URL Sessions (POST /x402/claim -> /s/<token> & /s/<token>/evm/<chain>)
 *   2. x402 v2 Per-Call Payment (HTTP 402 PAYMENT-REQUIRED -> PAYMENT-SIGNATURE -> PAYMENT-RESPONSE)
 *
 * Works across all 14 Holosol chains (Solana + 13 EVM chains) with zero external dependencies.
 */

import {
  HOLOSOL_BASE_URL,
  HOLOSOL_FACILITATOR_PREFERENCE,
  HOLOSOL_LIMITS,
  HOLOSOL_SOLANA_GRPC_URL,
  HOLOSOL_SOLANA_WS_URL,
  buildHolosolRpcUrl,
  resolveHolosolChain,
} from "./chains.mjs";

const BASE64_PATTERN = /^[A-Za-z0-9+/=_-]+$/;

/**
 * Redact tokens, query API keys, and base64 signatures from loggable strings.
 */
export function redactSensitive(text) {
  return String(text ?? "")
    .replace(/([?&](?:api[-_]?key|key|token|auth)=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/(\/s\/)[^/\s"']+/gi, "$1[REDACTED_SESSION]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]")
    .replace(/(PAYMENT-SIGNATURE:\s*)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]");
}

/**
 * Decode a base64 / base64url JSON header (PAYMENT-REQUIRED or PAYMENT-RESPONSE).
 */
export function decodeBase64Json(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !BASE64_PATTERN.test(trimmed)) return null;
  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  try {
    const json = Buffer.from(normalized + pad, "base64").toString("utf8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * Encode an object as standard base64 JSON for the PAYMENT-SIGNATURE header.
 */
export function encodeBase64Json(obj) {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") {
    return headers.get(name) ?? headers.get(name.toLowerCase());
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return String(v);
  }
  return null;
}

function normalizeHeaders(initHeaders) {
  const out = new Headers();
  if (!initHeaders) return out;
  if (initHeaders instanceof Headers) {
    initHeaders.forEach((v, k) => out.set(k, v));
    return out;
  }
  if (Array.isArray(initHeaders)) {
    for (const [k, v] of initHeaders) out.set(k, v);
    return out;
  }
  for (const [k, v] of Object.entries(initHeaders)) {
    if (v !== undefined && v !== null) out.set(k, String(v));
  }
  return out;
}

/**
 * Claim a Zero-SDK plain session URL on ANY of the 14 Holosol chains via POST /x402/claim.
 *
 * Accepts either Solana (`txSig`) or EVM (`txHash` / `txSig`) on-chain transfers of native gas
 * or USDC / USDT / USDG (or NOFLOWERS on Elysium) to the Holosol treasury.
 */
export async function claimHolosolSession({
  chain = "solana",
  txSig,
  txHash,
  baseUrl = HOLOSOL_BASE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetchImpl is required");
  }
  const chainInfo = resolveHolosolChain(chain);
  const hash = String(txSig ?? txHash ?? "").trim();
  if (!hash) {
    throw new Error("txSig (Solana) or txHash (EVM) is required for /x402/claim");
  }

  const cleanBase = String(baseUrl).replace(/\/+$/, "");
  const body =
    chainInfo.family === "solana"
      ? { chain: "solana", txSig: hash }
      : { chain: chainInfo.slug, txHash: hash, txSig: hash };

  const res = await fetchImpl(`${cleanBase}/x402/claim`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error || data?.message || `HTTP ${res.status}`;
    const err = new Error(`Holosol /x402/claim failed (${res.status}): ${redactSensitive(errMsg)}`);
    err.status = res.status;
    err.details = data;
    throw err;
  }

  const token = String(data.token ?? data.sessionToken ?? data.session ?? "").trim();
  if (!token) {
    throw new Error("Holosol /x402/claim response did not include a session token");
  }

  const solanaUrl = data.solanaUrl ?? buildHolosolRpcUrl("solana", { baseUrl: cleanBase, sessionToken: token });
  const rpcUrl = buildHolosolRpcUrl(chainInfo.slug, { baseUrl: cleanBase, sessionToken: token });

  return {
    token,
    chain: chainInfo.slug,
    rpcUrl,
    solanaUrl,
    evmUrl: (evmChain) => buildHolosolRpcUrl(evmChain, { baseUrl: cleanBase, sessionToken: token }),
    credits: typeof data.credits === "number" ? data.credits : Number(data.credits ?? 0),
    usdValue: data.usdValue ?? data.amountUsd ?? null,
    raw: data,
  };
}

/**
 * Select the best x402 v2 payment requirement from `accepts[]`.
 * Prefers 0-SOL-gas facilitators (`extra.feePayer`) and enforces `maxAmount` budget guard.
 */
export function selectHolosolPaymentRequirement(
  accepts,
  {
    facilitator,
    network,
    asset,
    maxAmount,
    preferZeroGas = true,
  } = {},
) {
  if (!Array.isArray(accepts) || accepts.length === 0) {
    throw new Error("No payment requirements found in x402 PAYMENT-REQUIRED accepts[]");
  }

  const normalizedFac = facilitator ? String(facilitator).trim().toLowerCase() : null;
  const normalizedNet = network ? String(network).trim().toLowerCase() : null;
  const normalizedAsset = asset ? String(asset).trim().toLowerCase() : null;
  const maxBig = maxAmount !== undefined && maxAmount !== null ? BigInt(maxAmount) : null;

  let candidates = accepts.filter((entry) => entry && typeof entry === "object");

  if (normalizedNet) {
    const byNet = candidates.filter((c) => String(c.network ?? "").toLowerCase() === normalizedNet);
    if (byNet.length > 0) candidates = byNet;
  }

  if (normalizedAsset) {
    const byAsset = candidates.filter((c) => String(c.asset ?? "").toLowerCase() === normalizedAsset);
    if (byAsset.length > 0) candidates = byAsset;
  }

  if (normalizedFac) {
    const byFac = candidates.filter((c) => {
      const f = String(c.extra?.facilitator ?? c.facilitator ?? "").toLowerCase();
      return f === normalizedFac || f.includes(normalizedFac);
    });
    if (byFac.length === 0) {
      throw new Error(`Requested x402 facilitator "${facilitator}" not offered in accepts[]`);
    }
    candidates = byFac;
  }

  if (maxBig !== null) {
    const withinBudget = candidates.filter((c) => {
      const amt = c.amount ?? c.maxAmountRequired;
      if (amt === undefined || amt === null) return false;
      try {
        return BigInt(String(amt)) <= maxBig;
      } catch {
        return false;
      }
    });
    if (withinBudget.length === 0) {
      throw new Error(`All x402 payment requirements exceed maxAmount budget (${maxBig.toString()})`);
    }
    candidates = withinBudget;
  }

  const score = (entry) => {
    let s = 0;
    const fac = String(entry.extra?.facilitator ?? entry.facilitator ?? "").toLowerCase();
    const hasFeePayer = Boolean(entry.extra?.feePayer);
    if (preferZeroGas && hasFeePayer) s += 1000;
    const prefIndex = HOLOSOL_FACILITATOR_PREFERENCE.findIndex((p) => fac.includes(p));
    if (prefIndex >= 0) s += (HOLOSOL_FACILITATOR_PREFERENCE.length - prefIndex) * 50;
    if (String(entry.network ?? "").startsWith("solana:")) s += 20;
    return s;
  };

  candidates.sort((a, b) => score(b) - score(a));
  return candidates[0];
}

/**
 * Create a drop-in fetch() wrapper for Holosol SuperRPC supporting:
 *   - Zero-SDK plain URL session mode (`/s/<token>` or `/s/<token>/evm/<chain>`)
 *   - x402 v2 automatic HTTP 402 negotiation (`PAYMENT-REQUIRED` -> `payHandler` -> `PAYMENT-SIGNATURE`)
 *   - Automatic session token caching (`PAYMENT-RESPONSE` / `X-Holosol-Session`) + re-auth on expiry
 *   - Credit & 5-call free dev trial header tracking
 */
export function createHolosolFetch({
  chain = "solana",
  baseUrl = HOLOSOL_BASE_URL,
  sessionToken = null,
  payHandler = null,
  topUpHandler = null,
  facilitator = null,
  network = null,
  asset = null,
  maxAmount = null,
  preferZeroGas = true,
  fetchImpl = globalThis.fetch,
  onTelemetry = null,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetchImpl is required");
  }
  const chainInfo = resolveHolosolChain(chain);
  const cleanBase = String(baseUrl).replace(/\/+$/, "");

  const state = {
    chain: chainInfo.slug,
    mode: sessionToken ? "zero-sdk-session" : "x402-v2",
    sessionToken: sessionToken ? String(sessionToken).trim() : null,
    bearerSessionToken: null,
    creditsRemaining: null,
    trialRemaining: null,
    paymentsCompleted: 0,
    topUpsCompleted: 0,
  };

  const resolveRequestUrl = (inputUrl) => {
    const raw = typeof inputUrl === "string" ? inputUrl : inputUrl instanceof URL ? inputUrl.toString() : "";
    if (state.sessionToken) {
      return buildHolosolRpcUrl(chainInfo.slug, { baseUrl: cleanBase, sessionToken: state.sessionToken });
    }
    if (raw && (raw.startsWith("http://") || raw.startsWith("https://"))) {
      return raw;
    }
    return buildHolosolRpcUrl(chainInfo.slug, { baseUrl: cleanBase });
  };

  const captureHeaders = (res) => {
    const creditsHdr = getHeader(res.headers, "X-Holosol-Credits-Remaining");
    if (creditsHdr !== null && creditsHdr !== "") {
      const n = Number(creditsHdr);
      if (Number.isFinite(n)) state.creditsRemaining = n;
    }
    const trialHdr = getHeader(res.headers, "X-Holosol-Trial-Remaining");
    if (trialHdr !== null && trialHdr !== "") {
      const n = Number(trialHdr);
      if (Number.isFinite(n)) state.trialRemaining = n;
    }
    const sessionHdr = getHeader(res.headers, "X-Holosol-Session");
    if (sessionHdr && sessionHdr.trim()) {
      state.bearerSessionToken = sessionHdr.trim();
    }
    const payRespHdr = getHeader(res.headers, "PAYMENT-RESPONSE");
    if (payRespHdr) {
      const decoded = decodeBase64Json(payRespHdr);
      if (decoded?.sessionToken) {
        state.bearerSessionToken = String(decoded.sessionToken).trim();
      }
      if (typeof decoded?.creditsRemaining === "number") {
        state.creditsRemaining = decoded.creditsRemaining;
      }
    }
    if (typeof onTelemetry === "function") {
      onTelemetry({
        status: res.status,
        mode: state.mode,
        chain: state.chain,
        creditsRemaining: state.creditsRemaining,
        trialRemaining: state.trialRemaining,
      });
    }
  };

  const holosolFetch = async (input, init = {}) => {
    const targetUrl = resolveRequestUrl(input);
    const baseHeaders = normalizeHeaders(init.headers);
    if (!state.sessionToken && state.bearerSessionToken && !baseHeaders.has("Authorization")) {
      baseHeaders.set("Authorization", `Bearer ${state.bearerSessionToken}`);
    }

    let response = await fetchImpl(targetUrl, { ...init, headers: baseHeaders });
    captureHeaders(response);

    if (response.status !== 402) {
      return response;
    }

    // Parse x402 v2 PAYMENT-REQUIRED challenge
    const payRequiredHeader = getHeader(response.headers, "PAYMENT-REQUIRED");
    const challengeFromHeader = decodeBase64Json(payRequiredHeader);
    let bodyJson = null;
    try {
      bodyJson = await response.clone().json();
    } catch {
      bodyJson = null;
    }
    const challenge = challengeFromHeader ?? bodyJson ?? {};

    // Clear stale bearer token if it caused a 402
    if (state.bearerSessionToken) {
      state.bearerSessionToken = null;
    }

    // Path 1: Zero-SDK plain session top-up handler (POST /x402/claim -> new /s/<token>)
    if (typeof topUpHandler === "function") {
      const topUp = await topUpHandler({
        chain: chainInfo.slug,
        challenge,
        currentSessionToken: state.sessionToken,
      });
      if (topUp && (topUp.token || topUp.sessionToken)) {
        state.sessionToken = String(topUp.token ?? topUp.sessionToken).trim();
        state.mode = "zero-sdk-session";
        state.topUpsCompleted += 1;
        const retryUrl = buildHolosolRpcUrl(chainInfo.slug, {
          baseUrl: cleanBase,
          sessionToken: state.sessionToken,
        });
        const retryHeaders = normalizeHeaders(init.headers);
        retryHeaders.delete("Authorization");
        const retryRes = await fetchImpl(retryUrl, { ...init, headers: retryHeaders });
        captureHeaders(retryRes);
        return retryRes;
      }
    }

    // Path 2: x402 v2 per-call payment signing
    if (typeof payHandler !== "function") {
      return response;
    }

    const accepts = challenge.accepts ?? bodyJson?.accepts ?? [];
    const accepted = selectHolosolPaymentRequirement(accepts, {
      facilitator,
      network,
      asset,
      maxAmount,
      preferZeroGas,
    });

    const payResult = await payHandler(accepted, challenge, { chain: chainInfo.slug, url: targetUrl });
    if (!payResult) {
      throw new Error("x402 payHandler returned empty payment payload");
    }

    const paymentEnvelope =
      typeof payResult === "string"
        ? payResult
        : payResult.x402Version && payResult.payload
          ? encodeBase64Json(payResult)
          : encodeBase64Json({
              x402Version: 2,
              accepted,
              payload: payResult.payload ?? payResult,
            });

    const paidUrl = buildHolosolRpcUrl(chainInfo.slug, { baseUrl: cleanBase });
    const retryHeaders = normalizeHeaders(init.headers);
    retryHeaders.delete("Authorization");
    retryHeaders.set("PAYMENT-SIGNATURE", paymentEnvelope);

    const paidRes = await fetchImpl(paidUrl, { ...init, headers: retryHeaders });
    captureHeaders(paidRes);
    if (paidRes.ok) {
      state.mode = "x402-v2";
      state.paymentsCompleted += 1;
    }
    return paidRes;
  };

  holosolFetch.getState = () => ({
    chain: state.chain,
    mode: state.mode,
    hasSessionToken: Boolean(state.sessionToken || state.bearerSessionToken),
    creditsRemaining: state.creditsRemaining,
    trialRemaining: state.trialRemaining,
    paymentsCompleted: state.paymentsCompleted,
    topUpsCompleted: state.topUpsCompleted,
  });

  holosolFetch.setSessionToken = (token) => {
    state.sessionToken = token ? String(token).trim() : null;
    state.mode = state.sessionToken ? "zero-sdk-session" : "x402-v2";
  };

  holosolFetch.rpcUrl = () => resolveRequestUrl("");

  return holosolFetch;
}

/**
 * Drop-in config object for @solana/web3.js `new Connection(endpoint, config)`,
 * replacing Helius / QuickNode endpoints in Jupiter, Meteora DLMM, and Orca bots.
 */
export function createHolosolConnectionOptions(options = {}) {
  const {
    commitment = "confirmed",
    wsEndpoint = HOLOSOL_SOLANA_WS_URL,
    confirmTransactionInitialTimeout = 60_000,
    ...transportOpts
  } = options;

  const endpoint = buildHolosolRpcUrl("solana", {
    baseUrl: transportOpts.baseUrl,
    sessionToken: transportOpts.sessionToken,
  });

  // Pure Zero-SDK mode needs no custom fetch when no payHandler/topUpHandler is set,
  // but providing our fetch still tracks credit headers and enables auto top-up/x402 fallback.
  const customFetch = createHolosolFetch({ ...transportOpts, chain: "solana" });

  return {
    endpoint,
    wsEndpoint,
    grpcEndpoint: HOLOSOL_SOLANA_GRPC_URL,
    connectionConfig: {
      commitment,
      wsEndpoint,
      confirmTransactionInitialTimeout,
      fetch: customFetch,
    },
    fetch: customFetch,
  };
}

/**
 * Lightweight multi-chain JSON-RPC 2.0 client exposing Holosol's 100x+ uncapped methods.
 */
export function createHolosolJsonRpcClient(options = {}) {
  const chainInfo = resolveHolosolChain(options.chain ?? "solana");
  const holosolFetch =
    typeof options.holosolFetch === "function"
      ? options.holosolFetch
      : createHolosolFetch({ ...options, chain: chainInfo.slug });

  let nextId = 1;

  async function request(method, params = []) {
    const id = nextId++;
    const res = await holosolFetch(holosolFetch.rpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.error?.message || data?.error || `HTTP ${res.status}`;
      const err = new Error(`Holosol RPC ${method} failed (${res.status}): ${redactSensitive(msg)}`);
      err.status = res.status;
      err.rpcError = data?.error ?? null;
      throw err;
    }
    if (data?.error) {
      const err = new Error(`JSON-RPC ${method} error (${data.error.code}): ${redactSensitive(data.error.message)}`);
      err.code = data.error.code;
      err.rpcError = data.error;
      throw err;
    }
    return data?.result;
  }

  async function batch(calls) {
    if (!Array.isArray(calls) || calls.length === 0) return [];
    if (calls.length > HOLOSOL_LIMITS.jsonRpcBatch) {
      throw new Error(
        `Batch length ${calls.length} exceeds Holosol limit (${HOLOSOL_LIMITS.jsonRpcBatch})`,
      );
    }
    const payload = calls.map((call, idx) => ({
      jsonrpc: "2.0",
      id: nextId + idx,
      method: call.method,
      params: call.params ?? [],
    }));
    nextId += calls.length;

    const res = await holosolFetch(holosolFetch.rpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(`Holosol RPC batch failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    if (!Array.isArray(data)) {
      throw new Error("Expected JSON-RPC array response for batch call");
    }
    const byId = new Map(data.map((entry) => [entry.id, entry]));
    return payload.map((req) => byId.get(req.id));
  }

  return {
    chain: chainInfo,
    rpcUrl: () => holosolFetch.rpcUrl(),
    getState: () => holosolFetch.getState(),
    setSessionToken: (token) => holosolFetch.setSessionToken(token),
    fetch: holosolFetch,
    request,
    batch,

    // Solana 100x+ uncapped helpers
    getMultipleAccounts(pubkeys, config = { encoding: "base64", commitment: "confirmed" }) {
      if (!Array.isArray(pubkeys)) throw new Error("pubkeys array is required");
      if (pubkeys.length > HOLOSOL_LIMITS.getMultipleAccounts) {
        throw new Error(
          `getMultipleAccounts key count ${pubkeys.length} exceeds Holosol limit (${HOLOSOL_LIMITS.getMultipleAccounts})`,
        );
      }
      return request("getMultipleAccounts", [pubkeys, config]);
    },

    getSignatureStatuses(signatures, config = { searchTransactionHistory: true }) {
      if (!Array.isArray(signatures)) throw new Error("signatures array is required");
      if (signatures.length > HOLOSOL_LIMITS.getSignatureStatuses) {
        throw new Error(
          `getSignatureStatuses count ${signatures.length} exceeds Holosol limit (${HOLOSOL_LIMITS.getSignatureStatuses})`,
        );
      }
      return request("getSignatureStatuses", [signatures, config]);
    },

    getSignaturesForAddress(address, config = { limit: 1000 }) {
      if (config?.limit && config.limit > HOLOSOL_LIMITS.getSignaturesForAddress) {
        throw new Error(
          `getSignaturesForAddress limit ${config.limit} exceeds Holosol limit (${HOLOSOL_LIMITS.getSignaturesForAddress})`,
        );
      }
      return request("getSignaturesForAddress", [address, config]);
    },

    getBlocks(startSlot, endSlot, commitment = "confirmed") {
      if (typeof endSlot === "number" && endSlot - startSlot > HOLOSOL_LIMITS.getBlocks) {
        throw new Error(
          `getBlocks slot span ${endSlot - startSlot} exceeds Holosol limit (${HOLOSOL_LIMITS.getBlocks})`,
        );
      }
      const params = endSlot !== undefined ? [startSlot, endSlot, commitment] : [startSlot, commitment];
      return request("getBlocks", params);
    },

    // EVM 100x+ uncapped helper (500k block span auto-split on all 13 EVM chains)
    ethGetLogs(filter) {
      if (chainInfo.family !== "evm") {
        throw new Error(`ethGetLogs requires an EVM chain; current chain is "${chainInfo.slug}"`);
      }
      if (
        typeof filter?.fromBlock === "string" &&
        typeof filter?.toBlock === "string" &&
        filter.fromBlock.startsWith("0x") &&
        filter.toBlock.startsWith("0x")
      ) {
        const span = Number(BigInt(filter.toBlock) - BigInt(filter.fromBlock));
        if (span > HOLOSOL_LIMITS.ethGetLogs) {
          throw new Error(`eth_getLogs block span ${span} exceeds Holosol limit (${HOLOSOL_LIMITS.ethGetLogs})`);
        }
      }
      return request("eth_getLogs", [filter]);
    },
  };
}

/**
 * Inspect legacy Helius / QuickNode environment variables and produce clean Holosol SuperRPC settings.
 * Never returns or logs legacy provider API keys.
 */
export function migrateLegacyRpcEnv(env = process.env, { chain = "solana", baseUrl = HOLOSOL_BASE_URL } = {}) {
  const legacyVarsDetected = [];
  const legacyPatterns = [
    ["HELIUS_API_KEY", /./],
    ["HELIUS_RPC_URL", /helius/i],
    ["QUICKNODE_RPC_URL", /quiknode|quicknode/i],
    ["QN_RPC_URL", /quiknode|quicknode/i],
    ["RPC_URL", /helius|quiknode|quicknode/i],
    ["SOLANA_RPC_URL", /helius|quiknode|quicknode/i],
  ];

  for (const [key, pattern] of legacyPatterns) {
    const val = env?.[key];
    if (typeof val === "string" && val.trim() && pattern.test(val)) {
      legacyVarsDetected.push(key);
    }
  }

  const sessionToken = env?.HOLOSOL_SESSION_TOKEN ? String(env.HOLOSOL_SESSION_TOKEN).trim() : null;
  const chainInfo = resolveHolosolChain(chain);
  const rpcUrl = buildHolosolRpcUrl(chainInfo.slug, { baseUrl, sessionToken });

  return {
    chain: chainInfo.slug,
    mode: sessionToken ? "zero-sdk-session" : "x402-v2",
    rpcUrl,
    wsUrl: chainInfo.family === "solana" ? HOLOSOL_SOLANA_WS_URL : null,
    grpcUrl: chainInfo.family === "solana" ? HOLOSOL_SOLANA_GRPC_URL : null,
    legacyVarsDetected,
    replacedLegacyProvider: legacyVarsDetected.length > 0,
  };
}
