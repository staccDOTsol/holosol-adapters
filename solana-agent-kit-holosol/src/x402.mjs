/**
 * Holosol x402 v2 & Zero-SDK Plain-URL (/x402/claim -> /s/<token>) transport layer.
 * Zero runtime dependencies; works in Node 20+, Bun, Deno, and browsers.
 */

import {
  HEADER_HOLOSOL_SESSION,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HOLOSOL_BASE_URL,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_CHAINS,
  HOLOSOL_EVM_CHAIN_SLUGS,
  HOLOSOL_FACILITATORS,
  SOLANA_ACCEPTED_MINTS,
  SOLANA_MAINNET_CAIP2,
  X402_VERSION,
  resolveHolosolChain,
} from "./constants.mjs";

export function normalizeBaseUrl(baseUrl = HOLOSOL_BASE_URL) {
  return String(baseUrl || HOLOSOL_BASE_URL).replace(/\/+$/, "");
}

export function encodeBase64Json(obj) {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}

export function decodeBase64Json(b64) {
  if (!b64 || typeof b64 !== "string") return null;
  const norm = b64.trim().replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(norm, "base64").toString("utf8"));
}

/**
 * Redacts session tokens, Bearer headers, API keys, and base58 secrets/signatures
 * before logging or bubbling errors.
 */
export function redactSecrets(input) {
  return String(input ?? "")
    .replace(/\/s\/[A-Za-z0-9._-]{6,}/g, "/s/[REDACTED_SESSION]")
    .replace(/\b(?:hk|hs|wst|tok)_[A-Za-z0-9_-]{6,}\b/g, "[REDACTED_SESSION]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]{6,}\b/gi, "Bearer [REDACTED]")
    .replace(/(api[-_]?key=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/(x-holosol-session:\s*)[^\r\n]+/gi, "$1[REDACTED]")
    .replace(/([1-9A-HJ-NP-Za-km-z]{80,96})/g, "[REDACTED_KEY_OR_SIG]");
}

/**
 * Builds the direct x402 v2 RPC URL for any of the 14 Holosol chains.
 */
export function getHolosolRpcUrl(chain = "solana", baseUrl = HOLOSOL_BASE_URL) {
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(
      `Unknown Holosol chain '${chain}'. Supported (${HOLOSOL_CHAIN_SLUGS.length}): ${HOLOSOL_CHAIN_SLUGS.join(", ")}`
    );
  }
  return `${normalizeBaseUrl(baseUrl)}${resolved.rpcPath}`;
}

/**
 * Builds the Zero-SDK plain session URL for any of the 14 Holosol chains:
 *   - Solana: https://holosol.xyz/s/<token>
 *   - EVM:    https://holosol.xyz/s/<token>/evm/<chain>
 */
export function getHolosolSessionUrl(chain = "solana", sessionToken, baseUrl = HOLOSOL_BASE_URL) {
  const token = String(sessionToken ?? "").trim();
  if (!token || /[/?#\\\s]/.test(token) || token.includes("..")) {
    throw new Error("Invalid Holosol session token");
  }
  const resolved = resolveHolosolChain(chain);
  if (!resolved) {
    throw new Error(
      `Unknown Holosol chain '${chain}'. Supported (${HOLOSOL_CHAIN_SLUGS.length}): ${HOLOSOL_CHAIN_SLUGS.join(", ")}`
    );
  }
  const root = normalizeBaseUrl(baseUrl);
  if (resolved.kind === "solana") {
    return `${root}/s/${encodeURIComponent(token)}`;
  }
  return `${root}/s/${encodeURIComponent(token)}/evm/${resolved.slug}`;
}

/**
 * Returns all 14 Zero-SDK plain drop-in URLs for a claimed session token.
 */
export function buildAllSessionUrls(sessionToken, baseUrl = HOLOSOL_BASE_URL) {
  const solanaUrl = getHolosolSessionUrl("solana", sessionToken, baseUrl);
  const evmUrls = {};
  for (const slug of HOLOSOL_EVM_CHAIN_SLUGS) {
    evmUrls[slug] = getHolosolSessionUrl(slug, sessionToken, baseUrl);
  }
  return {
    solanaUrl,
    evmUrls,
    allUrls: { solana: solanaUrl, ...evmUrls },
  };
}

/**
 * Extracts Holosol metering & trial headers from a Response.
 */
export function extractHolosolTelemetry(resp) {
  const get = (name) => resp?.headers?.get?.(name) ?? null;
  const toNum = (v) => (v !== null && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : null);
  return {
    creditsRemaining: toNum(get("x-holosol-credits-remaining")),
    creditsRequired: toNum(get("x-holosol-credits-required")),
    creditsCharged: toNum(get("x-holosol-credits-charged")),
    trialRemaining: toNum(get("x-holosol-trial-remaining")),
    feeUsd: toNum(get("x-holosol-fee-usd")),
    priceUsdPerCredit: toNum(get("x-holosol-price-usd-per-credit")),
    autoChunks: toNum(get("x-holosol-auto-chunks")),
    plane: get("x-holosol-plane"),
    cache: get("x-holosol-cache"),
  };
}

export async function parsePaymentRequired(responseOrHeader, fallbackBodyText = null) {
  if (typeof responseOrHeader === "string") return decodeBase64Json(responseOrHeader);
  const hdr =
    responseOrHeader?.headers?.get?.(HEADER_PAYMENT_REQUIRED) ??
    responseOrHeader?.headers?.[HEADER_PAYMENT_REQUIRED.toLowerCase()] ??
    null;
  if (hdr) return decodeBase64Json(hdr);
  const text =
    fallbackBodyText ??
    (typeof responseOrHeader?.text === "function" ? await responseOrHeader.text() : null);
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

/**
 * Selects an x402 v2 payment rail from `accepts[]` (defaults to Solana USDC 0-SOL-gas facilitator).
 */
export function selectPaymentRail(
  required,
  { network = SOLANA_MAINNET_CAIP2, asset = "usdc", facilitator = "auto" } = {}
) {
  if (!required || !Array.isArray(required.accepts) || required.accepts.length === 0) {
    throw new Error("x402 PaymentRequired payload has no accepts[] rails");
  }

  const normalizedNet = String(network || SOLANA_MAINNET_CAIP2).trim();
  if (normalizedNet === SOLANA_MAINNET_CAIP2 || normalizedNet.toLowerCase() === "solana") {
    const wantSol = String(asset).toLowerCase() === "sol";
    const wantMint = wantSol ? SOLANA_ACCEPTED_MINTS.WSOL : SOLANA_ACCEPTED_MINTS.USDC;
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
      if (!pinned) throw new Error(`Unsupported Holosol facilitator '${facilitator}'`);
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

  // Match EVM CAIP-2 (e.g. eip155:8453) or chain slug (e.g. "base")
  const chainMeta = resolveHolosolChain(normalizedNet);
  const targetCaip2 = chainMeta ? chainMeta.caip2 : normalizedNet;
  const evmRail = required.accepts.find((a) => a.scheme === "exact" && a.network === targetCaip2);
  if (!evmRail) {
    throw new Error(`No x402 exact rail advertised for network '${targetCaip2}'`);
  }
  const decimals = Number(evmRail.extra?.decimals ?? 6);
  return {
    accepted: { ...evmRail },
    facilitatorId: detectFacilitatorId(evmRail),
    feePayer: evmRail.extra?.feePayer ?? null,
    includeMemo: false,
    amountAtomic: BigInt(evmRail.amount),
    decimals,
    isZeroSolGas: false,
  };
}

/**
 * Builds an x402 v2 payment envelope echoing `resource` and `extensions.bazaar`.
 */
export function buildX402PaymentEnvelope(required, accepted, payload) {
  const bazaarExt = required?.extensions?.bazaar;
  return {
    x402Version: X402_VERSION,
    ...(required?.resource ? { resource: required.resource } : {}),
    accepted,
    payload,
    ...(bazaarExt ? { extensions: { bazaar: bazaarExt } } : {}),
  };
}

export function summarizeQuote(required, opts = {}) {
  const sel = selectPaymentRail(required, opts);
  const amountUsd = sel.decimals === 6 ? Number(sel.amountAtomic) / 1e6 : null;
  return {
    x402Version: required.x402Version ?? X402_VERSION,
    resourceUrl: required.resource?.url ?? null,
    network: sel.accepted.network,
    facilitator: sel.facilitatorId,
    facilitatorUrl: sel.accepted.extra?.facilitator ?? null,
    feePayer: sel.feePayer,
    zeroSolGas: sel.isZeroSolGas,
    memoIncluded: sel.includeMemo,
    bazaarPresent: Boolean(required?.extensions?.bazaar),
    asset: sel.accepted.asset,
    symbol: sel.accepted.extra?.symbol ?? (sel.decimals === 6 ? "USDC" : "NATIVE"),
    amountAtomic: sel.amountAtomic.toString(),
    amountUsd,
    payTo: sel.accepted.payTo,
    acceptsCount: required.accepts.length,
    dynamicPricing: required.dynamicPricing ?? null,
  };
}

function extractSessionToken(resp) {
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
      // ignore malformed header
    }
  }
  return null;
}

/**
 * Drop-in x402 v2 + Zero-SDK `fetch` wrapper compatible with `@solana/web3.js`
 * (`new Connection(url, { fetch })`), `solana-agent-kit`, `viem`, `ethers`, and plain `fetch()`.
 */
export function createHolosolFetch(opts = {}) {
  const baseFetch = opts.baseFetch ?? globalThis.fetch.bind(globalThis);
  const payHandler = opts.payHandler ?? null;
  const facilitator = opts.facilitator ?? "auto";
  const asset = opts.asset ?? "usdc";
  const network = opts.network ?? SOLANA_MAINNET_CAIP2;
  const maxPaymentUsd = opts.maxPaymentUsd ?? 0.05;
  const simulateOnly = Boolean(opts.simulateOnly);
  let sessionToken = opts.sessionToken ?? null;

  const buildHeaders = (initHeaders, extra = {}) => {
    const h = new Headers(initHeaders ?? {});
    if (sessionToken) {
      if (!h.has(HEADER_HOLOSOL_SESSION)) h.set(HEADER_HOLOSOL_SESSION, sessionToken);
      if (!h.has("authorization")) h.set("authorization", `Bearer ${sessionToken}`);
    }
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== null) h.set(k, String(v));
    }
    return h;
  };

  const wrappedFetch = async (input, init = {}) => {
    const mergedHeaders = input instanceof Request && !init.headers ? input.headers : init.headers;
    let resp = await baseFetch(input, {
      ...init,
      headers: buildHeaders(mergedHeaders),
    });

    const tok = extractSessionToken(resp);
    if (tok) sessionToken = tok;

    if (resp.status === 402) {
      const bodyText = await resp.text();
      const required = await parsePaymentRequired(resp, bodyText);
      const selection = selectPaymentRail(required, { network, asset, facilitator });
      const quote = summarizeQuote(required, { network, asset, facilitator });

      if (opts.onQuote) opts.onQuote(quote, required);

      if (quote.amountUsd !== null && quote.amountUsd > maxPaymentUsd) {
        throw new Error(
          `Holosol x402: quoted payment $${quote.amountUsd.toFixed(6)} exceeds maxPaymentUsd $${maxPaymentUsd}`
        );
      }

      if (simulateOnly) {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            error: {
              code: -32002,
              message: "Holosol simulate-only mode: HTTP 402 quote parsed without signing",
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

      if (typeof payHandler !== "function") {
        throw new Error(
          `Holosol x402: HTTP 402 received (${quote.symbol} ${quote.amountAtomic} on ${quote.network}). ` +
            `Supply payHandler for x402 v2 auto-pay, or claim a Zero-SDK plain URL via POST /x402/claim -> /s/<token>.`
        );
      }

      // Clear stale session before paying fresh
      sessionToken = null;

      const signedOrEnvelope = await payHandler({
        required,
        selection,
        quote,
        buildEnvelope: (payload) => buildX402PaymentEnvelope(required, selection.accepted, payload),
      });

      const sigHeader =
        typeof signedOrEnvelope === "string"
          ? signedOrEnvelope
          : encodeBase64Json(
              signedOrEnvelope?.x402Version
                ? signedOrEnvelope
                : buildX402PaymentEnvelope(required, selection.accepted, signedOrEnvelope)
            );

      resp = await baseFetch(input, {
        ...init,
        headers: buildHeaders(mergedHeaders, { [HEADER_PAYMENT_SIGNATURE]: sigHeader }),
      });

      const nextTok = extractSessionToken(resp);
      if (nextTok) sessionToken = nextTok;

      const payRespHdr = resp.headers?.get?.(HEADER_PAYMENT_RESPONSE);
      if (payRespHdr && opts.onPaymentResponse) {
        try {
          opts.onPaymentResponse(decodeBase64Json(payRespHdr), resp);
        } catch {
          // ignore malformed response header
        }
      }
    }

    return resp;
  };

  wrappedFetch.getSessionToken = () => sessionToken;
  wrappedFetch.setSessionToken = (tok) => {
    sessionToken = tok ? String(tok).trim() : null;
  };
  return wrappedFetch;
}
