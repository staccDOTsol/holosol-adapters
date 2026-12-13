/**
 * Holosol SuperRPC x402 v2 + Zero-SDK `/x402/claim` -> `/s/<token>` transport engine.
 * Supports all 14 chains (Solana Mainnet + 13 EVM chains), zero-SOL-gas facilitators
 * (PayAI, Kobaru, Ultravioleta), Bazaar extension echo, SPL Memo, session token caching,
 * and automatic failover from exhausted Zero-SDK `/s/<token>` URLs to x402 v2 signing.
 */

import {
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_CLAIM_URL,
  HOLOSOL_RPC_URL,
  HOLOSOL_UPSTREAM_URL,
  SOLANA_MAINNET_CAIP2,
  assertValidSessionToken,
  buildAllSessionUrls,
  buildHolosolSessionUrl,
  getHolosolRpcUrl,
  normalizeBaseUrl,
  parseHolosolSessionUrl,
  resolveHolosolChain,
} from "./chains.mjs";
import {
  HOLOSOL_DISCOVERY_MEMO,
  USDC_SOLANA_MINT,
  WSOL_MINT,
  buildSignedX402SolanaTransaction,
  createKeypairFromSecretBytes,
  loadSolanaKeypairFile,
  loadSolanaKeypairFromString,
} from "./solana-tx.mjs";

export const X402_VERSION = 2;
export const HEADER_PAYMENT_REQUIRED = "PAYMENT-REQUIRED";
export const HEADER_PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE";
export const HEADER_PAYMENT_RESPONSE = "PAYMENT-RESPONSE";
export const HEADER_HOLOSOL_SESSION = "X-Holosol-Session";
export const HEADER_HOLOSOL_CREDITS_REMAINING = "X-Holosol-Credits-Remaining";
export const HEADER_HOLOSOL_TRIAL_REMAINING = "X-Holosol-Trial-Remaining";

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

export const DEFAULT_BLOCKHASH_RPCS = Object.freeze([
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
]);

export function encodeBase64Json(obj) {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}

export function decodeBase64Json(b64) {
  if (!b64 || typeof b64 !== "string") return null;
  const norm = b64.trim().replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(norm, "base64").toString("utf8"));
}

/**
 * Redact session URLs, bearer tokens, Holosol session keys, API keys, and base58 secrets from logs/errors.
 */
export function redactSecrets(input) {
  return String(input ?? "")
    .replace(/(\/s\/)[A-Za-z0-9_-]{6,256}/g, "$1[REDACTED_SESSION]")
    .replace(/\b(?:hk|wst|hs|ses)_[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_SESSION]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi, "Bearer [REDACTED]")
    .replace(/(api[-_]?key=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/(x-holosol-session:\s*)[^\r\n]+/gi, "$1[REDACTED]")
    .replace(/([1-9A-HJ-NP-Za-km-z]{80,96})/g, "[REDACTED_KEY_OR_SIG]");
}

export async function parsePaymentRequired(responseOrHeader, fallbackBodyText = null) {
  if (typeof responseOrHeader === "string") return decodeBase64Json(responseOrHeader);
  const hdr =
    responseOrHeader?.headers?.get?.(HEADER_PAYMENT_REQUIRED) ??
    responseOrHeader?.headers?.[HEADER_PAYMENT_REQUIRED.toLowerCase()] ??
    null;
  if (hdr) return decodeBase64Json(hdr);
  const text =
    fallbackBodyText ?? (typeof responseOrHeader?.text === "function" ? await responseOrHeader.text() : null);
  if (text) {
    const parsed = JSON.parse(text);
    if (parsed && Array.isArray(parsed.accepts)) return parsed;
  }
  throw new Error("HTTP 402 response missing PAYMENT-REQUIRED header and accepts[] body");
}

export function detectFacilitatorId(rail) {
  const hint = `${rail?.extra?.facilitator ?? ""} ${rail?.extra?.feePayer ?? ""}`.toLowerCase();
  if (hint.includes("payai") || hint.includes(HOLOSOL_FACILITATORS.payai.feePayer.toLowerCase())) return "payai";
  if (hint.includes("kobaru") || hint.includes(HOLOSOL_FACILITATORS.kobaru.feePayer.toLowerCase())) return "kobaru";
  if (hint.includes("ultravioleta") || hint.includes(HOLOSOL_FACILITATORS.ultravioleta.feePayer.toLowerCase())) {
    return "ultravioleta";
  }
  return "custom";
}

export function selectSolanaRail(required, { asset = "usdc", facilitator = "auto" } = {}) {
  if (!required || !Array.isArray(required.accepts) || required.accepts.length === 0) {
    throw new Error("x402 PaymentRequired payload has no accepts[] rails");
  }
  const wantSol = String(asset).toLowerCase() === "sol";
  const wantMint = wantSol ? WSOL_MINT : USDC_SOLANA_MINT;
  const baseRail = required.accepts.find(
    (a) => a.scheme === "exact" && a.network === SOLANA_MAINNET_CAIP2 && a.asset === wantMint
  );
  if (!baseRail) {
    throw new Error(`No Solana exact ${wantSol ? "SOL" : "USDC"} rail advertised in 402 accepts[]`);
  }
  if (wantSol) {
    return {
      accepted: { ...baseRail },
      facilitatorId: "holosol-native",
      feePayer: baseRail.extra?.feePayer ?? null,
      includeMemo: false,
      amountAtomic: BigInt(baseRail.amount),
      decimals: Number(baseRail.extra?.decimals ?? 9),
      isZeroSolGas: Boolean(baseRail.extra?.feePayer),
    };
  }
  const normalizedFac = String(facilitator ?? "auto").trim().toLowerCase();
  let pinned = null;
  if (normalizedFac !== "auto") {
    pinned = HOLOSOL_FACILITATORS[normalizedFac] ?? null;
    if (!pinned) throw new Error(`Unsupported facilitator '${facilitator}'`);
  }
  const detectedId = pinned ? pinned.id : detectFacilitatorId(baseRail);
  const facSpec = pinned ?? HOLOSOL_FACILITATORS[detectedId] ?? null;
  const feePayer = pinned?.feePayer ?? baseRail.extra?.feePayer ?? facSpec?.feePayer ?? null;
  const facilitatorUrl = pinned?.url ?? baseRail.extra?.facilitator ?? facSpec?.url ?? undefined;
  const minMicro = BigInt(facSpec?.minMicroUsdc ?? 100);
  const quotedMicro = BigInt(baseRail.amount);
  const amountAtomic = quotedMicro >= minMicro ? quotedMicro : minMicro;
  const includeMemo = Boolean(facSpec?.supportsMemo);

  return {
    accepted: {
      ...baseRail,
      amount: amountAtomic.toString(),
      extra: {
        ...(baseRail.extra ?? {}),
        ...(feePayer ? { feePayer } : {}),
        ...(facilitatorUrl ? { facilitator: facilitatorUrl } : {}),
        symbol: "USDC",
        decimals: 6,
      },
    },
    facilitatorId: detectedId,
    feePayer,
    includeMemo,
    amountAtomic,
    decimals: 6,
    isZeroSolGas: Boolean(feePayer),
  };
}

export async function fetchRecentBlockhash(rpcUrls = DEFAULT_BLOCKHASH_RPCS, fetchFn = globalThis.fetch) {
  let lastErr;
  for (const url of rpcUrls) {
    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getLatestBlockhash",
          params: [{ commitment: "confirmed" }],
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const bh = data?.result?.value?.blockhash;
      if (typeof bh === "string" && bh.length >= 32) return bh;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("Failed to fetch recent Solana blockhash");
}

export async function buildSolanaPaymentPayload({
  required,
  payerKeypair,
  asset = "usdc",
  facilitator = "auto",
  recentBlockhash = null,
  blockhashRpcUrls = DEFAULT_BLOCKHASH_RPCS,
  fetchFn = globalThis.fetch,
  maxPaymentUsd = 0.05,
  memoText = HOLOSOL_DISCOVERY_MEMO,
}) {
  const selection = selectSolanaRail(required, { asset, facilitator });
  if (selection.decimals === 6 && Number(selection.amountAtomic) / 1e6 > maxPaymentUsd) {
    throw new Error(
      `Quoted payment $${(Number(selection.amountAtomic) / 1e6).toFixed(6)} exceeds maxPaymentUsd $${maxPaymentUsd}`
    );
  }
  const blockhash = recentBlockhash ?? (await fetchRecentBlockhash(blockhashRpcUrls, fetchFn));
  const signed = buildSignedX402SolanaTransaction({
    payerKeypair,
    feePayer: selection.feePayer,
    payTo: selection.accepted.payTo,
    amountAtomic: selection.amountAtomic,
    recentBlockhash: blockhash,
    asset: selection.accepted.asset,
    decimals: selection.decimals,
    includeMemo: selection.includeMemo,
    memoText,
  });
  const bazaarExt = required?.extensions?.bazaar;
  const paymentPayload = {
    x402Version: X402_VERSION,
    ...(required.resource ? { resource: required.resource } : {}),
    accepted: selection.accepted,
    payload: { transaction: signed.txBase64 },
    ...(bazaarExt ? { extensions: { bazaar: bazaarExt } } : {}),
  };
  return {
    paymentPayload,
    headerValue: encodeBase64Json(paymentPayload),
    selection,
    bazaarEchoed: Boolean(bazaarExt),
    memoIncluded: selection.includeMemo,
    txBase64: signed.txBase64,
  };
}

export function summarizeQuote(required, opts = {}) {
  const sel = selectSolanaRail(required, opts);
  return {
    x402Version: required.x402Version,
    resourceUrl: required.resource?.url ?? null,
    facilitator: sel.facilitatorId,
    facilitatorUrl: sel.accepted.extra?.facilitator ?? null,
    feePayer: sel.feePayer,
    zeroSolGas: sel.isZeroSolGas,
    memoIncluded: sel.includeMemo,
    bazaarPresent: Boolean(required?.extensions?.bazaar),
    asset: sel.accepted.asset,
    symbol: sel.accepted.extra?.symbol ?? (sel.decimals === 6 ? "USDC" : "SOL"),
    amountAtomic: sel.amountAtomic.toString(),
    amountUsd: sel.decimals === 6 ? Number(sel.amountAtomic) / 1e6 : null,
    payTo: sel.accepted.payTo,
    acceptsCount: required.accepts.length,
  };
}

/**
 * Resolve a Solana signer keypair from direct options or an Anchor-style wallet object (`wallet.payer`).
 */
export function resolveKeypairOption(opts = {}) {
  if (opts.payerKeypair) return opts.payerKeypair;
  if (opts.x402Keypair) return opts.x402Keypair;
  if (opts.secretKey instanceof Uint8Array || Array.isArray(opts.secretKey)) {
    return createKeypairFromSecretBytes(opts.secretKey);
  }
  if (typeof opts.keypairPath === "string" && opts.keypairPath.trim()) {
    return loadSolanaKeypairFile(opts.keypairPath);
  }
  if (typeof opts.keypairString === "string" && opts.keypairString.trim()) {
    return loadSolanaKeypairFromString(opts.keypairString);
  }
  const walletPayer = opts.wallet?.payer;
  if (walletPayer) {
    if (walletPayer.secretKey instanceof Uint8Array || Array.isArray(walletPayer.secretKey)) {
      return createKeypairFromSecretBytes(walletPayer.secretKey);
    }
    if (typeof walletPayer.sign === "function" && walletPayer.publicKeyBytes instanceof Uint8Array) {
      return walletPayer;
    }
  }
  return null;
}

function extractSessionTokenFromResponse(resp) {
  const direct = resp?.headers?.get?.(HEADER_HOLOSOL_SESSION);
  if (direct && direct.trim()) return direct.trim();
  const payResp = resp?.headers?.get?.(HEADER_PAYMENT_RESPONSE);
  if (payResp) {
    try {
      const parsed = decodeBase64Json(payResp);
      if (parsed && typeof parsed.sessionToken === "string" && parsed.sessionToken.trim()) {
        return parsed.sessionToken.trim();
      }
    } catch {
      // ignore malformed PAYMENT-RESPONSE
    }
  }
  return null;
}

function parseOptionalHeaderInt(resp, name) {
  const raw = resp?.headers?.get?.(name);
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function extractRequestUrl(input) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  if (input && typeof input === "object" && typeof input.url === "string") return input.url;
  return "";
}

/**
 * Validate a transaction identifier for Zero-SDK `/x402/claim`.
 * Solana signatures are Base58 (64 to 96 chars); EVM tx hashes are 0x + 64 hex chars.
 */
export function validateClaimTxId(chain, txId) {
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(`Unknown Holosol chain '${chain}'. Supported: ${HOLOSOL_CHAIN_SLUGS.join(", ")}`);
  }
  const clean = String(txId ?? "").trim();
  if (!clean) throw new Error("Transaction signature/hash is required for /x402/claim");
  if (resolved.family === "solana") {
    if (!/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(clean)) {
      throw new Error("Invalid Solana transaction signature format for /x402/claim");
    }
  } else {
    if (!/^0x[0-9a-fA-F]{64}$/.test(clean)) {
      throw new Error(`Invalid EVM transaction hash format for chain '${resolved.slug}' (expected 0x + 64 hex chars)`);
    }
  }
  return { chain: resolved, txId: clean };
}

/**
 * Claim a Zero-SDK universal `/s/<token>` session via `POST /x402/claim`.
 * Works for all 14 chains (Solana SOL/USDC/USDT/USDG + 13 EVM chains native gas/USDC/USDT/USDG/NOFLOWERS).
 * One minted token unlocks BOTH `https://holosol.xyz/s/<token>` (Solana) and
 * `https://holosol.xyz/s/<token>/evm/<chain>` (all 13 EVM chains).
 */
export async function claimHolosolSession({
  chain = "solana",
  txSig,
  txHash,
  baseUrl = HOLOSOL_UPSTREAM_URL,
  claimUrl,
  fetchFn = globalThis.fetch,
  signal,
} = {}) {
  const rawTx = txSig ?? txHash;
  const { chain: resolved, txId } = validateClaimTxId(chain, rawTx);
  const base = normalizeBaseUrl(baseUrl);
  const endpoint = claimUrl || (base === HOLOSOL_UPSTREAM_URL ? HOLOSOL_CLAIM_URL : `${base}/x402/claim`);

  const payload =
    resolved.family === "solana"
      ? { chain: "solana", txSig: txId, txHash: txId }
      : { chain: resolved.slug, txHash: txId, txSig: txId };

  const resp = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!resp.ok) {
    const errMsg = redactSecrets(data?.error?.message ?? data?.error ?? text ?? `HTTP ${resp.status}`);
    const err = new Error(`Holosol /x402/claim failed (HTTP ${resp.status}): ${errMsg}`);
    err.status = resp.status;
    err.code = resp.status === 409 ? "ALREADY_CLAIMED" : "CLAIM_FAILED";
    throw err;
  }

  let token =
    data?.token ??
    data?.sessionToken ??
    data?.session?.token ??
    null;

  if (!token) {
    const candidateUrl = data?.sessionUrl ?? data?.rpcUrl ?? data?.solanaUrl ?? data?.url ?? null;
    const parsed = candidateUrl ? parseHolosolSessionUrl(candidateUrl) : null;
    if (parsed) token = parsed.token;
  }
  if (!token) {
    throw new Error("Holosol /x402/claim succeeded but response did not contain a session token or /s/<token> URL");
  }

  const cleanToken = assertValidSessionToken(token);
  const allUrls = buildAllSessionUrls(cleanToken, base);
  const solanaUrl = data?.solanaUrl ?? data?.sessionUrl ?? allUrls.solana;
  const chainUrl = allUrls[resolved.slug];
  const evmSessionUrls = {};
  for (const slug of HOLOSOL_CHAIN_SLUGS) {
    if (slug !== "solana") evmSessionUrls[slug] = allUrls[slug];
  }

  return {
    token: cleanToken,
    chain: resolved.slug,
    txId,
    sessionUrl: solanaUrl,
    solanaUrl,
    chainUrl,
    evmSessionUrls,
    allSessionUrls: allUrls,
    credits: data?.credits ?? data?.creditsGranted ?? data?.balance ?? null,
    usdValue: data?.usdValue ?? data?.amountUsd ?? null,
    asset: data?.asset ?? data?.symbol ?? null,
    raw: data,
  };
}

/**
 * Drop-in dual-mode `fetch` wrapper supporting:
 *   1. Zero-SDK plain session URLs (`/s/<token>` & `/s/<token>/evm/<chain>`), tracking
 *      `X-Holosol-Credits-Remaining` and `X-Holosol-Trial-Remaining`.
 *   2. Automatic x402 v2 402 payment signing (PayAI/Kobaru/Ultravioleta, 0-SOL gas USDC or native SOL,
 *      Bazaar echo, SPL Memo, `X-Holosol-Session` caching).
 *   3. Optional automatic failover from an exhausted `/s/<token>` URL to x402 v2 `/rpc` or `/evm/<chain>`.
 */
export function createHolosolFetch(opts = {}) {
  const baseFetch = opts.baseFetch ?? globalThis.fetch.bind(globalThis);
  const payerKeypair = resolveKeypairOption(opts);
  const payHandler = opts.payHandler ?? null;
  const facilitator = opts.facilitator ?? "auto";
  const asset = opts.asset ?? "usdc";
  const simulateOnly = Boolean(opts.simulateOnly);
  const maxPaymentUsd = opts.maxPaymentUsd ?? 0.05;
  const blockhashRpcUrls = opts.blockhashRpcUrls ?? DEFAULT_BLOCKHASH_RPCS;
  const fallbackToX402 = opts.fallbackToX402 !== false;

  const parsedInitialUrl = opts.sessionUrl ? parseHolosolSessionUrl(opts.sessionUrl) : null;
  let sessionToken = opts.sessionToken
    ? assertValidSessionToken(opts.sessionToken)
    : parsedInitialUrl?.token ?? null;
  let creditsRemaining = null;
  let trialRemaining = null;
  let lastMode = sessionToken ? "zero-sdk-session" : "x402-v2";

  const buildHeaders = (initHeaders, extra = {}, { includeSessionHeaders = true } = {}) => {
    const h = new Headers(initHeaders ?? {});
    if (includeSessionHeaders && sessionToken) {
      if (!h.has(HEADER_HOLOSOL_SESSION)) h.set(HEADER_HOLOSOL_SESSION, sessionToken);
      if (!h.has("authorization") && !h.has("x-api-key")) h.set("authorization", `Bearer ${sessionToken}`);
    }
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== null) h.set(k, String(v));
    }
    return h;
  };

  const trackResponseHeaders = (resp) => {
    const tok = extractSessionTokenFromResponse(resp);
    if (tok) sessionToken = tok;
    const credits = parseOptionalHeaderInt(resp, HEADER_HOLOSOL_CREDITS_REMAINING);
    if (credits !== null) {
      creditsRemaining = credits;
      if (opts.onCreditsUpdate) opts.onCreditsUpdate({ creditsRemaining, trialRemaining, response: resp });
    }
    const trial = parseOptionalHeaderInt(resp, HEADER_HOLOSOL_TRIAL_REMAINING);
    if (trial !== null) {
      trialRemaining = trial;
      if (opts.onCreditsUpdate) opts.onCreditsUpdate({ creditsRemaining, trialRemaining, response: resp });
    }
  };

  const wrappedFetch = async (input, init = {}) => {
    const reqUrl = extractRequestUrl(input);
    const parsedReqSession = parseHolosolSessionUrl(reqUrl);
    const isPlainSessionRequest = Boolean(parsedReqSession);
    if (parsedReqSession && !sessionToken) {
      sessionToken = parsedReqSession.token;
    }

    const mergedHeaders = input instanceof Request && !init.headers ? input.headers : init.headers;
    let resp = await baseFetch(input, {
      ...init,
      headers: buildHeaders(mergedHeaders, {}, { includeSessionHeaders: !isPlainSessionRequest }),
    });

    trackResponseHeaders(resp);
    if (resp.ok) {
      lastMode = isPlainSessionRequest ? "zero-sdk-session" : sessionToken ? "x402-session-cache" : "free-or-trial";
      return resp;
    }

    if (resp.status === 402) {
      const bodyText = await resp.text();
      if (isPlainSessionRequest && opts.onSessionExhausted) {
        opts.onSessionExhausted({ url: redactSecrets(reqUrl), creditsRemaining: 0 });
      }
      if (isPlainSessionRequest && !fallbackToX402) {
        return new Response(bodyText, { status: 402, headers: resp.headers });
      }

      const required = await parsePaymentRequired(resp, bodyText);
      const quote = summarizeQuote(required, { asset, facilitator });
      if (opts.onQuote) opts.onQuote(quote, required);

      if (simulateOnly) {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            error: {
              code: -32002,
              message: "Holosol simulate-only mode: 402 quote parsed without signing",
              data: { quote },
            },
          }),
          {
            status: 402,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "x-holosol-simulate-only": "true",
            },
          }
        );
      }

      if (!payHandler && !payerKeypair) {
        if (isPlainSessionRequest) {
          return new Response(bodyText, { status: 402, headers: resp.headers });
        }
        throw new Error(
          "Holosol x402: HTTP 402 received but no payerKeypair, secretKey, keypairPath, wallet.payer, or payHandler provided"
        );
      }

      // Clear stale cached session token before retrying with a fresh x402 v2 payment signature.
      sessionToken = null;
      let sigHeader;
      if (payHandler) {
        sigHeader = encodeBase64Json(await payHandler(required));
      } else {
        const built = await buildSolanaPaymentPayload({
          required,
          payerKeypair,
          asset,
          facilitator,
          recentBlockhash: opts.recentBlockhash ?? null,
          blockhashRpcUrls,
          fetchFn: baseFetch,
          maxPaymentUsd,
        });
        sigHeader = built.headerValue;
      }

      // If the failed request targeted an exhausted `/s/<token>` URL, retry against the direct x402 v2 URL.
      let retryInput = input;
      if (parsedReqSession) {
        retryInput = getHolosolRpcUrl(parsedReqSession.chain, parsedReqSession.baseUrl);
      }

      resp = await baseFetch(retryInput, {
        ...init,
        headers: buildHeaders(mergedHeaders, { [HEADER_PAYMENT_SIGNATURE]: sigHeader }, { includeSessionHeaders: false }),
      });

      trackResponseHeaders(resp);
      lastMode = "x402-v2";

      const payRespHdr = resp.headers.get(HEADER_PAYMENT_RESPONSE);
      if (payRespHdr && opts.onPaymentResponse) {
        try {
          opts.onPaymentResponse(decodeBase64Json(payRespHdr), resp);
        } catch {
          // ignore
        }
      }
    }

    return resp;
  };

  wrappedFetch.getSessionTokenPresent = () => Boolean(sessionToken);
  wrappedFetch.setSessionToken = (nextToken) => {
    sessionToken = nextToken ? assertValidSessionToken(nextToken) : null;
  };
  wrappedFetch.clearSessionToken = () => {
    sessionToken = null;
  };
  wrappedFetch.getCreditsRemaining = () => creditsRemaining;
  wrappedFetch.getTrialRemaining = () => trialRemaining;
  wrappedFetch.getLastMode = () => lastMode;
  wrappedFetch.getSessionUrl = (chain = "solana", baseUrl = HOLOSOL_UPSTREAM_URL) => {
    if (!sessionToken) return null;
    return buildHolosolSessionUrl(sessionToken, chain, baseUrl);
  };
  wrappedFetch.hasX402Signer = () => Boolean(payerKeypair || payHandler);

  return wrappedFetch;
}
