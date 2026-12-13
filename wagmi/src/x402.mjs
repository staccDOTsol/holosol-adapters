/**
 * Holosol x402 v2 protocol helpers + Zero-SDK /x402/claim session client.
 * Works in Node 20+, browsers, Bun, and Cloudflare Workers with zero runtime dependencies.
 */

import {
  HOLOSOL_BASE_URL,
  HOLOSOL_EVM_CHAINS,
  getHolosolRpcUrl,
  normalizeBaseUrl,
  resolveChain,
  resolveEvmChain,
  validateSessionToken,
} from "./chains.mjs";

export const X402_VERSION = 2;
export const HEADER_PAYMENT_REQUIRED = "PAYMENT-REQUIRED";
export const HEADER_PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE";
export const HEADER_PAYMENT_RESPONSE = "PAYMENT-RESPONSE";
export const HEADER_HOLOSOL_SESSION = "X-Holosol-Session";
export const HEADER_TRIAL_REMAINING = "X-Holosol-Trial-Remaining";
export const HEADER_CREDITS_REMAINING = "X-Holosol-Credits-Remaining";
export const HEADER_CREDITS_CHARGED = "X-Holosol-Credits-Charged";
export const HEADER_FEE_USD = "X-Holosol-Fee-Usd";
export const HEADER_AUTO_CHUNKS = "X-Holosol-Auto-Chunks";

export const HOLOSOL_TREASURY = Object.freeze({
  evm: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
  solana: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
  solanaUsdcAta: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
  solanaUsdtAta: "8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn",
  solanaUsdgAta: "Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC",
});

export function encodeBase64Json(obj) {
  const json = JSON.stringify(obj);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(json, "utf8").toString("base64");
  }
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function decodeBase64Json(input) {
  if (!input || typeof input !== "string") return null;
  const normalized = input.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== "undefined") {
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * Redact session tokens, bearer credentials, API keys, and base58 secrets from error strings.
 */
export function redactSecrets(input) {
  return String(input ?? "")
    .replace(/(\/s\/)([^/\s?"'#]+)/gi, "$1[REDACTED_SESSION]")
    .replace(/\b(?:hk|wst|hs)_[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_SESSION]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi, "Bearer [REDACTED]")
    .replace(/(api[-_]?key=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/(x-holosol-session:\s*)[^\r\n]+/gi, "$1[REDACTED]")
    .replace(/(payment-signature:\s*)[^\r\n]+/gi, "$1[REDACTED]")
    .replace(/([1-9A-HJ-NP-Za-km-z]{80,96})/g, "[REDACTED_KEY_OR_SIG]");
}

function getHeaderCaseInsensitive(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? null;
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

/**
 * Parse a Holosol x402 v2 HTTP 402 response from the PAYMENT-REQUIRED header or JSON body.
 */
export async function parsePaymentRequired(responseOrHeader, fallbackBodyText = null) {
  if (typeof responseOrHeader === "string") {
    return decodeBase64Json(responseOrHeader);
  }
  const hdr = getHeaderCaseInsensitive(responseOrHeader?.headers, HEADER_PAYMENT_REQUIRED);
  if (hdr) {
    return decodeBase64Json(hdr);
  }
  const text =
    fallbackBodyText ??
    (typeof responseOrHeader?.text === "function" ? await responseOrHeader.text() : null);
  if (text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (parsed && Array.isArray(parsed.accepts)) return parsed;
    if (parsed?.error?.data && Array.isArray(parsed.error.data.accepts)) {
      return {
        x402Version: parsed.error.data.x402Version ?? X402_VERSION,
        error: parsed.error.message,
        resource: parsed.resource ?? parsed.error.data.resource,
        accepts: parsed.error.data.accepts,
        extensions: parsed.extensions ?? parsed.error.data.extensions,
        agentGuide: parsed.error.data.agentGuide,
      };
    }
  }
  throw new Error("HTTP 402 response missing PAYMENT-REQUIRED header and accepts[] body");
}

/**
 * Estimate the USD value of a quoted x402 rail when denominated in a 6-decimal USD stablecoin.
 */
export function estimateRailUsd(rail) {
  if (!rail || rail.amount === undefined || rail.amount === null) return null;
  const symbol = String(rail.extra?.symbol ?? "").toUpperCase();
  const decimals = Number(rail.extra?.decimals ?? (symbol === "USDC" || symbol === "USDT" || symbol === "USDG" ? 6 : NaN));
  if (!Number.isFinite(decimals)) return null;
  if (symbol === "USDC" || symbol === "USDT" || symbol === "USDG" || decimals === 6) {
    return Number(BigInt(rail.amount)) / 10 ** decimals;
  }
  return null;
}

/**
 * Select the best matching payment rail from x402 v2 accepts[].
 * Prefers exact EVM rails matching the target chain (or Base / Ethereum USDC), or explicit network/facilitator overrides.
 */
export function selectX402Rail(
  required,
  { chain = null, network = null, scheme = "exact", asset = null, facilitator = null, preferEvm = true } = {}
) {
  if (!required || !Array.isArray(required.accepts) || required.accepts.length === 0) {
    throw new Error("x402 PaymentRequired payload has no accepts[] rails");
  }

  let candidates = required.accepts.filter((r) => !scheme || r.scheme === scheme);
  if (candidates.length === 0) candidates = required.accepts;

  if (network) {
    const wanted = String(network).trim().toLowerCase();
    const byNet = candidates.filter((r) => String(r.network ?? "").toLowerCase() === wanted);
    if (byNet.length > 0) candidates = byNet;
    else throw new Error(`No x402 rail matching network '${network}' in accepts[]`);
  }

  if (asset) {
    const wanted = String(asset).trim().toLowerCase();
    const byAsset = candidates.filter(
      (r) =>
        String(r.asset ?? "").toLowerCase() === wanted ||
        String(r.extra?.symbol ?? "").toLowerCase() === wanted
    );
    if (byAsset.length > 0) candidates = byAsset;
    else throw new Error(`No x402 rail matching asset '${asset}' in accepts[]`);
  }

  if (facilitator) {
    const wanted = String(facilitator).trim().toLowerCase();
    const byFac = candidates.filter((r) =>
      String(r.extra?.facilitator ?? "").toLowerCase().includes(wanted)
    );
    if (byFac.length > 0) candidates = byFac;
    else throw new Error(`No x402 rail matching facilitator '${facilitator}' in accepts[]`);
  }

  const resolvedChain = chain ? resolveEvmChain(chain) : null;
  if (resolvedChain && !network) {
    const sameChain = candidates.find(
      (r) => String(r.network ?? "").toLowerCase() === resolvedChain.caip2
    );
    if (sameChain) return sameChain;
  }

  if (preferEvm && !network) {
    const baseUsdc = candidates.find((r) => String(r.network ?? "").toLowerCase() === "eip155:8453");
    if (baseUsdc) return baseUsdc;
    const anyEvm = candidates.find((r) => String(r.network ?? "").startsWith("eip155:"));
    if (anyEvm) return anyEvm;
  }

  return candidates[0];
}

function randomHex32() {
  const bytes = new Uint8Array(32);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseEip155ChainId(network) {
  const m = /^eip155:(\d+)$/i.exec(String(network ?? ""));
  if (!m) {
    throw new Error(`Expected eip155:<chainId> network for EVM EIP-3009 signing, got '${network}'`);
  }
  return Number.parseInt(m[1], 10);
}

/**
 * Build standard x402 v2 EVM EIP-3009 TransferWithAuthorization typed data for viem/Wagmi signTypedData.
 */
export function buildEip3009TypedData(rail, fromAddress, { nowSec = Math.floor(Date.now() / 1000), nonce = null } = {}) {
  if (!fromAddress || typeof fromAddress !== "string") {
    throw new Error("EVM signer account address is required for EIP-3009 signing");
  }
  const chainId = parseEip155ChainId(rail.network);
  const maxTimeout = Number(rail.maxTimeoutSeconds ?? 60);
  const validAfter = BigInt(Math.max(0, nowSec - 60));
  const validBefore = BigInt(nowSec + Math.max(30, maxTimeout));
  const value = BigInt(rail.amount);
  const authNonce = nonce ?? randomHex32();

  const authorization = {
    from: fromAddress,
    to: rail.payTo,
    value: value.toString(),
    validAfter: validAfter.toString(),
    validBefore: validBefore.toString(),
    nonce: authNonce,
  };

  const typedData = {
    domain: {
      name: rail.extra?.name ?? "USD Coin",
      version: String(rail.extra?.version ?? "2"),
      chainId,
      verifyingContract: rail.asset,
    },
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: fromAddress,
      to: rail.payTo,
      value,
      validAfter,
      validBefore,
      nonce: authNonce,
    },
  };

  return { typedData, authorization };
}

function extractWalletAddress(walletClient) {
  if (!walletClient) return null;
  if (typeof walletClient.account === "string") return walletClient.account;
  if (typeof walletClient.account?.address === "string") return walletClient.account.address;
  if (typeof walletClient.address === "string") return walletClient.address;
  return null;
}

/**
 * Sign an x402 v2 EVM exact payment using a Wagmi/viem WalletClient ({ account, signTypedData }).
 */
export async function signEvmExactPayment(walletClient, required, rail, { nowSec, nonce } = {}) {
  if (!walletClient || typeof walletClient.signTypedData !== "function") {
    throw new Error("WalletClient signer must expose signTypedData()");
  }
  const fromAddress = extractWalletAddress(walletClient);
  if (!fromAddress) {
    throw new Error("WalletClient signer must have an account address");
  }
  const { typedData, authorization } = buildEip3009TypedData(rail, fromAddress, { nowSec, nonce });
  const signature = await walletClient.signTypedData({
    account: walletClient.account ?? fromAddress,
    ...typedData,
  });

  const bazaarExt = required?.extensions?.bazaar;
  return {
    x402Version: X402_VERSION,
    ...(required.resource ? { resource: required.resource } : {}),
    accepted: rail,
    payload: {
      signature,
      authorization,
    },
    ...(bazaarExt ? { extensions: { bazaar: bazaarExt } } : {}),
  };
}

/**
 * Normalize a payment payload or pre-encoded header string from any supported signer form:
 * 1. Async function: (paymentRequired, ctx) => payloadObj | base64String
 * 2. Wagmi / viem WalletClient: { account, signTypedData }
 * 3. Custom signer object: { signPayment(required, ctx) } or { signX402(required, ctx) }
 */
export async function resolvePaymentSignature({
  signer,
  required,
  rail,
  request,
  url,
  chain,
  maxPaymentUsd = 0.05,
}) {
  const estUsd = estimateRailUsd(rail);
  if (estUsd !== null && Number.isFinite(maxPaymentUsd) && estUsd > maxPaymentUsd) {
    const err = new Error(
      `Quoted x402 payment $${estUsd.toFixed(6)} exceeds maxPaymentUsd $${maxPaymentUsd}`
    );
    err.nonRetryable = true;
    err.code = -32042;
    err.status = 402;
    throw err;
  }

  let signedResult;
  const ctx = { rail, request, url, chain };

  try {
    if (typeof signer === "function") {
      signedResult = await signer(required, ctx);
    } else if (signer && typeof signer.signPayment === "function") {
      signedResult = await signer.signPayment(required, ctx);
    } else if (signer && typeof signer.signX402 === "function") {
      signedResult = await signer.signX402(required, ctx);
    } else if (signer && typeof signer.signTypedData === "function") {
      signedResult = await signEvmExactPayment(signer, required, rail);
    } else {
      throw new Error(
        "Unsupported Holosol signer: provide a Wagmi/viem WalletClient ({ account, signTypedData }), a signPayment() object, or a signer function"
      );
    }
  } catch (err) {
    if (err && typeof err === "object") err.nonRetryable = true;
    throw err;
  }

  if (typeof signedResult === "string" && signedResult.trim()) {
    return {
      headerValue: signedResult.trim(),
      paymentPayload: null,
      rail,
    };
  }

  if (!signedResult || typeof signedResult !== "object") {
    throw new Error("Holosol signer returned an empty payment payload");
  }

  const bazaarExt = required?.extensions?.bazaar;
  const paymentPayload =
    signedResult.x402Version && signedResult.accepted && signedResult.payload
      ? signedResult
      : {
          x402Version: X402_VERSION,
          ...(required.resource ? { resource: required.resource } : {}),
          accepted: signedResult.accepted ?? rail,
          payload: signedResult.payload ?? signedResult,
          ...(bazaarExt ? { extensions: { bazaar: bazaarExt } } : {}),
        };

  return {
    headerValue: encodeBase64Json(paymentPayload),
    paymentPayload,
    rail: paymentPayload.accepted,
  };
}

/**
 * Extract Holosol response telemetry headers and optional reusable session token.
 */
export function extractResponseMeta(response) {
  const headers = response?.headers;
  const directSession = getHeaderCaseInsensitive(headers, HEADER_HOLOSOL_SESSION);
  const paymentResponseRaw = getHeaderCaseInsensitive(headers, HEADER_PAYMENT_RESPONSE);
  let paymentResponse = null;
  if (paymentResponseRaw) {
    try {
      paymentResponse = decodeBase64Json(paymentResponseRaw);
    } catch {
      paymentResponse = null;
    }
  }

  const sessionToken =
    (directSession && directSession.trim()) ||
    (typeof paymentResponse?.sessionToken === "string" && paymentResponse.sessionToken.trim()) ||
    null;

  const parseIntHeader = (name) => {
    const val = getHeaderCaseInsensitive(headers, name);
    if (val === null || val === undefined || val === "") return null;
    const n = Number.parseInt(String(val), 10);
    return Number.isFinite(n) ? n : null;
  };

  const parseFloatHeader = (name) => {
    const val = getHeaderCaseInsensitive(headers, name);
    if (val === null || val === undefined || val === "") return null;
    const n = Number.parseFloat(String(val));
    return Number.isFinite(n) ? n : null;
  };

  return {
    sessionToken,
    paymentResponse,
    trialRemaining: parseIntHeader(HEADER_TRIAL_REMAINING),
    creditsRemaining: parseIntHeader(HEADER_CREDITS_REMAINING),
    creditsCharged: parseIntHeader(HEADER_CREDITS_CHARGED),
    feeUsd: parseFloatHeader(HEADER_FEE_USD),
    autoChunks: parseIntHeader(HEADER_AUTO_CHUNKS),
  };
}

/**
 * Zero-SDK /x402/claim helper across all 14 Holosol chains (Solana + 13 EVM chains).
 * Exchanges a funded mainnet tx hash/signature for a universal plain-URL session token
 * usable on https://holosol.xyz/s/<token> and https://holosol.xyz/s/<token>/evm/<chain>.
 */
export async function claimHolosolSession({
  chain,
  txHash = null,
  txSig = null,
  baseUrl = HOLOSOL_BASE_URL,
  fetchFn = globalThis.fetch,
  signal = undefined,
} = {}) {
  const resolved = resolveChain(chain);
  if (!resolved) {
    throw new Error(`Unknown Holosol chain '${String(chain)}' for /x402/claim`);
  }
  const hash = String(txHash ?? txSig ?? "").trim();
  if (!hash) {
    throw new Error("claimHolosolSession requires txHash (EVM) or txSig (Solana)");
  }
  if (resolved.family === "evm" && !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
    throw new Error(`Invalid EVM txHash '${hash}' for chain '${resolved.slug}'`);
  }
  if (resolved.family === "solana" && !/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(hash)) {
    throw new Error("Invalid Solana txSig format for /x402/claim");
  }
  if (typeof fetchFn !== "function") {
    throw new Error("No fetch implementation available for claimHolosolSession");
  }

  const origin = normalizeBaseUrl(baseUrl);
  const endpoint = `${origin}/x402/claim`;
  const body =
    resolved.family === "solana"
      ? { chain: "solana", txSig: hash }
      : { chain: resolved.slug, txHash: hash };

  const res = await fetchFn(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const msg = redactSecrets(data?.error?.message ?? data?.error ?? data?.message ?? `HTTP ${res.status}`);
    const err = new Error(`Holosol /x402/claim failed (${res.status}): ${msg}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  const rawToken =
    data?.sessionToken ??
    data?.token ??
    (typeof data?.url === "string" ? data.url.match(/\/s\/([^/?#]+)/)?.[1] : null);

  if (!rawToken) {
    throw new Error("Holosol /x402/claim succeeded but response did not include a sessionToken");
  }
  const sessionToken = validateSessionToken(rawToken);
  const solanaUrl = getHolosolRpcUrl({ chain: "solana", sessionToken, baseUrl: origin });
  const evmUrls = Object.freeze(
    Object.fromEntries(
      Object.keys(HOLOSOL_EVM_CHAINS).map((slug) => [
        slug,
        getHolosolRpcUrl({ chain: slug, sessionToken, baseUrl: origin }),
      ])
    )
  );

  return {
    sessionToken,
    chain: resolved,
    solanaUrl,
    evmUrls,
    getUrl(targetChain = resolved) {
      return getHolosolRpcUrl({ chain: targetChain, sessionToken, baseUrl: origin });
    },
    credits: data?.credits ?? data?.creditsAdded ?? data?.creditsRemaining ?? null,
    usdValue: data?.usdValue ?? null,
    raw: data,
  };
}
