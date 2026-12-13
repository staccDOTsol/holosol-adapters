/**
 * @holosol/wagmi
 * Drop-in Wagmi v2 and viem v2 transport for Holosol SuperRPC across all 13 EVM chains
 * (including Robinhood Chain 4663) supporting x402 v2 auto-pay and Zero-SDK /x402/claim plain URLs.
 */

import {
  HOLOSOL_ALL_CHAINS,
  HOLOSOL_BASE_URL,
  HOLOSOL_EVM_CHAINS,
  HOLOSOL_SOLANA_CHAIN,
  defineHolosolChain,
  elysiumChain,
  getHolosolEvmUrl,
  getHolosolRpcUrl,
  holosolArbitrum,
  holosolAvalanche,
  holosolBase,
  holosolBnb,
  holosolChains,
  holosolChainsById,
  holosolChainsBySlug,
  holosolElysium,
  holosolEthereum,
  holosolHyperEvm,
  holosolMonad,
  holosolOptimism,
  holosolPolygon,
  holosolRobinhood,
  holosolSei,
  holosolXlayer,
  hyperEvmChain,
  monadChain,
  normalizeBaseUrl,
  resolveChain,
  resolveEvmChain,
  robinhoodChain,
  validateSessionToken,
} from "./chains.mjs";

import {
  HEADER_AUTO_CHUNKS,
  HEADER_CREDITS_CHARGED,
  HEADER_CREDITS_REMAINING,
  HEADER_FEE_USD,
  HEADER_HOLOSOL_SESSION,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HEADER_TRIAL_REMAINING,
  HOLOSOL_TREASURY,
  X402_VERSION,
  buildEip3009TypedData,
  claimHolosolSession,
  decodeBase64Json,
  encodeBase64Json,
  estimateRailUsd,
  extractResponseMeta,
  parsePaymentRequired,
  redactSecrets,
  resolvePaymentSignature,
  selectX402Rail,
  signEvmExactPayment,
} from "./x402.mjs";

export {
  HEADER_AUTO_CHUNKS,
  HEADER_CREDITS_CHARGED,
  HEADER_CREDITS_REMAINING,
  HEADER_FEE_USD,
  HEADER_HOLOSOL_SESSION,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HEADER_TRIAL_REMAINING,
  HOLOSOL_ALL_CHAINS,
  HOLOSOL_BASE_URL,
  HOLOSOL_EVM_CHAINS,
  HOLOSOL_SOLANA_CHAIN,
  HOLOSOL_TREASURY,
  X402_VERSION,
  buildEip3009TypedData,
  claimHolosolSession,
  decodeBase64Json,
  defineHolosolChain,
  elysiumChain,
  encodeBase64Json,
  estimateRailUsd,
  extractResponseMeta,
  getHolosolEvmUrl,
  getHolosolRpcUrl,
  holosolArbitrum,
  holosolAvalanche,
  holosolBase,
  holosolBnb,
  holosolChains,
  holosolChainsById,
  holosolChainsBySlug,
  holosolElysium,
  holosolEthereum,
  holosolHyperEvm,
  holosolMonad,
  holosolOptimism,
  holosolPolygon,
  holosolRobinhood,
  holosolSei,
  holosolXlayer,
  hyperEvmChain,
  monadChain,
  normalizeBaseUrl,
  parsePaymentRequired,
  redactSecrets,
  resolveChain,
  resolveEvmChain,
  resolvePaymentSignature,
  robinhoodChain,
  selectX402Rail,
  signEvmExactPayment,
  validateSessionToken,
};

export const FREE_EVM_PROBE_METHODS = Object.freeze(new Set(["eth_chainId"]));
export const MAX_HOLOSOL_BATCH_SIZE = 500;

export class HolosolRpcError extends Error {
  constructor(message, { code = -32603, status = null, data = undefined, details = undefined } = {}) {
    super(redactSecrets(message));
    this.name = "HolosolRpcError";
    this.code = code;
    this.status = status;
    this.data = data;
    this.details = details ? redactSecrets(details) : this.message;
  }
}

export class HolosolPaymentRequiredError extends HolosolRpcError {
  constructor(message, { paymentRequired = null, rail = null, baseUrl = HOLOSOL_BASE_URL, data = undefined } = {}) {
    super(message, { code: -32042, status: 402, data: data ?? paymentRequired });
    this.name = "HolosolPaymentRequiredError";
    this.paymentRequired = paymentRequired;
    this.rail = rail;
    this.claimUrl = `${normalizeBaseUrl(baseUrl)}/x402/claim`;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientStatus(status) {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function buildSignal(timeoutMs, externalSignal) {
  if (!timeoutMs && !externalSignal) return undefined;
  const timeoutSignal =
    timeoutMs && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  if (timeoutSignal && externalSignal && typeof AbortSignal.any === "function") {
    return AbortSignal.any([externalSignal, timeoutSignal]);
  }
  return externalSignal ?? timeoutSignal;
}

function normalizeTransportArgs(arg1, arg2) {
  if (
    arg1 !== null &&
    arg1 !== undefined &&
    (typeof arg1 === "string" || typeof arg1 === "number" || (typeof arg1 === "object" && "id" in arg1 && !("chain" in arg1)))
  ) {
    return { ...(arg2 ?? {}), chain: arg1 };
  }
  return { ...(arg1 ?? {}) };
}

/**
 * Create a standalone x402 v2 + Zero-SDK session fetch wrapper compatible with viem's http(url, { fetchFn }).
 */
export function createHolosolFetch(options = {}) {
  const baseFetch = options.fetchFn ?? globalThis.fetch?.bind(globalThis);
  if (typeof baseFetch !== "function") {
    throw new Error("createHolosolFetch requires globalThis.fetch or an explicit fetchFn");
  }

  const baseUrl = normalizeBaseUrl(options.baseUrl ?? HOLOSOL_BASE_URL);
  const signer = options.signer ?? null;
  const sessionMode = options.sessionMode === "header" ? "header" : "url";
  const maxPaymentUsd = options.maxPaymentUsd ?? 0.05;
  const simulateOnly = Boolean(options.simulateOnly);
  const railOptions = {
    chain: options.chain ?? null,
    network: options.network ?? null,
    scheme: options.scheme ?? "exact",
    asset: options.asset ?? null,
    facilitator: options.facilitator ?? null,
    preferEvm: options.preferEvm ?? true,
  };

  let sessionToken = options.sessionToken ? validateSessionToken(options.sessionToken) : null;
  let lastMeta = {
    sessionToken,
    paymentResponse: null,
    trialRemaining: null,
    creditsRemaining: null,
    creditsCharged: null,
    feeUsd: null,
    autoChunks: null,
  };

  const rewriteUrlForSession = (rawUrl, tok) => {
    if (!tok || sessionMode !== "url") return rawUrl;
    const str = String(rawUrl);
    if (str.includes("/s/")) return str;
    const evmMatch = str.match(/^(https?:\/\/[^/]+)\/evm\/([a-z0-9-]+)(\?.*)?$/i);
    if (evmMatch) {
      return `${evmMatch[1]}/s/${tok}/evm/${evmMatch[2]}${evmMatch[3] ?? ""}`;
    }
    const solMatch = str.match(/^(https?:\/\/[^/]+)\/rpc(\?.*)?$/i);
    if (solMatch) {
      return `${solMatch[1]}/s/${tok}${solMatch[2] ?? ""}`;
    }
    return str;
  };

  const stripSessionFromUrl = (rawUrl) => {
    const str = String(rawUrl);
    const evmMatch = str.match(/^(https?:\/\/[^/]+)\/s\/[^/]+\/evm\/([a-z0-9-]+)(\?.*)?$/i);
    if (evmMatch) {
      return `${evmMatch[1]}/evm/${evmMatch[2]}${evmMatch[3] ?? ""}`;
    }
    const solMatch = str.match(/^(https?:\/\/[^/]+)\/s\/[^/?#]+(\?.*)?$/i);
    if (solMatch) {
      return `${solMatch[1]}/rpc${solMatch[2] ?? ""}`;
    }
    return str;
  };

  const buildHeaders = (initHeaders, extra = {}) => {
    const h = new Headers(initHeaders ?? {});
    if (sessionToken && sessionMode === "header" && !h.has(HEADER_HOLOSOL_SESSION)) {
      h.set(HEADER_HOLOSOL_SESSION, sessionToken);
    }
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== null) h.set(k, String(v));
    }
    return h;
  };

  const updateMeta = (response) => {
    const meta = extractResponseMeta(response);
    if (meta.sessionToken) {
      sessionToken = validateSessionToken(meta.sessionToken);
    }
    lastMeta = {
      ...lastMeta,
      ...meta,
      sessionToken,
    };
    if (options.onResponseMeta) options.onResponseMeta(lastMeta, response);
    if (meta.trialRemaining !== null && options.onTrialRemaining) {
      options.onTrialRemaining(meta.trialRemaining, response);
    }
    if (meta.creditsRemaining !== null && options.onCreditsRemaining) {
      options.onCreditsRemaining(meta.creditsRemaining, response);
    }
    return meta;
  };

  const wrappedFetch = async (input, init = {}) => {
    const rawUrl = typeof input === "string" ? input : input?.url ?? String(input);
    const baseHeaders = input instanceof Request && !init.headers ? input.headers : init.headers;
    const targetUrl = rewriteUrlForSession(rawUrl, sessionToken);

    let response = await baseFetch(targetUrl, {
      ...init,
      headers: buildHeaders(baseHeaders),
    });

    updateMeta(response);

    if (response.status !== 402) {
      return response;
    }

    // Session token may have been exhausted; clear before x402 negotiation.
    if (sessionToken) {
      sessionToken = null;
      lastMeta = { ...lastMeta, sessionToken: null };
    }

    const bodyText = await response.text();
    const required = await parsePaymentRequired(response, bodyText);
    const rail = selectX402Rail(required, railOptions);

    if (options.onQuote) {
      options.onQuote({ rail, required, estimatedUsd: estimateRailUsd(rail) });
    }

    if (simulateOnly) {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          error: {
            code: -32042,
            message: "Holosol simulateOnly: HTTP 402 parsed without signing",
            data: { rail, estimatedUsd: estimateRailUsd(rail), x402Version: required.x402Version ?? X402_VERSION },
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

    if (!signer) {
      throw new HolosolPaymentRequiredError(
        `Holosol HTTP 402 Payment Required. Provide a signer for x402 v2 auto-pay or claim a Zero-SDK plain URL via POST ${baseUrl}/x402/claim`,
        { paymentRequired: required, rail, baseUrl }
      );
    }

    const resolvedSig = await resolvePaymentSignature({
      signer,
      required,
      rail,
      request: init.body,
      url: stripSessionFromUrl(rawUrl),
      chain: railOptions.chain,
      maxPaymentUsd,
    });

    const retryUrl = stripSessionFromUrl(rawUrl);
    response = await baseFetch(retryUrl, {
      ...init,
      headers: buildHeaders(baseHeaders, { [HEADER_PAYMENT_SIGNATURE]: resolvedSig.headerValue }),
    });

    const settledMeta = updateMeta(response);
    if (settledMeta.paymentResponse && options.onPaymentSettled) {
      options.onPaymentSettled(settledMeta.paymentResponse, settledMeta, response);
    }

    return response;
  };

  wrappedFetch.getSessionToken = () => sessionToken;
  wrappedFetch.setSessionToken = (tok) => {
    sessionToken = tok ? validateSessionToken(tok) : null;
    lastMeta = { ...lastMeta, sessionToken };
  };
  wrappedFetch.getLastMeta = () => ({ ...lastMeta });
  return wrappedFetch;
}

/**
 * Drop-in Wagmi v2 and viem v2 transport for Holosol SuperRPC.
 *
 * Usage (Wagmi v2):
 *   createConfig({
 *     chains: [base, robinhoodChain],
 *     transports: {
 *       [base.id]: holosolTransport({ chain: "base", sessionToken }),
 *       [robinhoodChain.id]: holosolTransport({ chain: 4663, signer }),
 *     },
 *   })
 *
 * Usage (viem v2):
 *   createPublicClient({
 *     chain: robinhoodChain,
 *     transport: holosolTransport({ chain: "robinhood", sessionToken }),
 *   })
 */
export function holosolTransport(optionsOrChain = {}, maybeOptions = undefined) {
  const opts = normalizeTransportArgs(optionsOrChain, maybeOptions);
  const baseUrl = normalizeBaseUrl(opts.baseUrl ?? HOLOSOL_BASE_URL);
  const defaultRetryCount = opts.retryCount ?? 2;
  const defaultRetryDelay = opts.retryDelay ?? 150;
  const defaultTimeout = opts.timeout ?? 15_000;
  const sessionMode = opts.sessionMode === "header" ? "header" : "url";
  const initialSessionToken = opts.sessionToken ? validateSessionToken(opts.sessionToken) : null;

  return function holosolTransportFactory({
    chain: factoryChain = undefined,
    retryCount: factoryRetryCount = undefined,
    timeout: factoryTimeout = undefined,
  } = {}) {
    const chainInput = opts.chain ?? factoryChain;
    const resolvedChain = resolveEvmChain(chainInput);
    if (!resolvedChain) {
      const supported = Object.keys(HOLOSOL_EVM_CHAINS).join(", ");
      throw new Error(
        `holosolTransport requires a supported Holosol EVM chain (got '${String(chainInput)}'). Supported: ${supported}`
      );
    }

    const timeout = opts.timeout ?? factoryTimeout ?? defaultTimeout;
    const retryCount = opts.retryCount ?? factoryRetryCount ?? defaultRetryCount;
    const retryDelay = defaultRetryDelay;
    const baseFetch = opts.fetchFn ?? globalThis.fetch?.bind(globalThis);
    if (typeof baseFetch !== "function") {
      throw new Error("holosolTransport requires globalThis.fetch or an explicit fetchFn");
    }

    const holosolFetch = createHolosolFetch({
      ...opts,
      chain: resolvedChain,
      baseUrl,
      sessionToken: initialSessionToken,
      sessionMode,
      fetchFn: baseFetch,
    });

    let claimPromise = null;
    const ensureClaimedSession = async (method) => {
      if (!opts.claim || holosolFetch.getSessionToken()) return;
      if (FREE_EVM_PROBE_METHODS.has(method)) return;
      if (!claimPromise) {
        claimPromise = claimHolosolSession({
          ...opts.claim,
          baseUrl,
          fetchFn: baseFetch,
        })
          .then((claimed) => {
            holosolFetch.setSessionToken(claimed.sessionToken);
            if (opts.onSessionClaimed) opts.onSessionClaimed(claimed);
            return claimed;
          })
          .catch((err) => {
            claimPromise = null;
            throw err;
          });
      }
      await claimPromise;
    };

    const currentUrl = () =>
      getHolosolEvmUrl(resolvedChain, {
        sessionToken: sessionMode === "url" ? holosolFetch.getSessionToken() : null,
        baseUrl,
      });

    let nextId = 1;

    const sendPayload = async (payload, reqOpts = {}) => {
      const effectiveTimeout = reqOpts.timeout ?? timeout;
      const effectiveRetries = reqOpts.retryCount ?? retryCount;
      const customHeaders = new Headers(opts.fetchOptions?.headers ?? {});
      if (!customHeaders.has("content-type")) {
        customHeaders.set("content-type", "application/json");
      }

      let lastError = null;
      for (let attempt = 0; attempt <= effectiveRetries; attempt++) {
        const url = currentUrl();
        try {
          const res = await holosolFetch(url, {
            ...(opts.fetchOptions ?? {}),
            method: "POST",
            headers: customHeaders,
            body: JSON.stringify(payload),
            signal: buildSignal(effectiveTimeout, reqOpts.signal ?? opts.fetchOptions?.signal),
          });

          if (!res.ok) {
            const text = await res.text();
            let parsed = null;
            try {
              parsed = text ? JSON.parse(text) : null;
            } catch {
              parsed = null;
            }

            if (isTransientStatus(res.status) && attempt < effectiveRetries) {
              await sleep(retryDelay * 2 ** attempt);
              continue;
            }

            const errMsg = parsed?.error?.message ?? parsed?.error ?? `HTTP ${res.status} from ${url}`;
            throw new HolosolRpcError(errMsg, {
              code: parsed?.error?.code ?? res.status,
              status: res.status,
              data: parsed?.error?.data ?? parsed,
              details: text || errMsg,
            });
          }

          const json = await res.json();
          return json;
        } catch (err) {
          lastError = err;
          if (err instanceof HolosolPaymentRequiredError) throw err;
          if (err?.nonRetryable) {
            throw new HolosolRpcError(err.message ?? "Holosol x402 signing error", {
              code: err.code ?? -32042,
              status: err.status ?? 402,
              details: err.message,
            });
          }
          if (err instanceof HolosolRpcError && (!err.status || !isTransientStatus(err.status))) {
            throw err;
          }
          if (attempt < effectiveRetries) {
            await sleep(retryDelay * 2 ** attempt);
            continue;
          }
          if (err instanceof HolosolRpcError) throw err;
          throw new HolosolRpcError(err?.message ?? "Holosol transport request failed", {
            code: err?.code ?? -32603,
            status: err?.status ?? null,
            details: err?.message,
          });
        }
      }

      throw lastError;
    };

    // Optional JSON-RPC batch scheduler (up to Holosol's 500-item batch cap).
    const batchCfg = opts.batch
      ? {
          batchSize: Math.min(
            MAX_HOLOSOL_BATCH_SIZE,
            Math.max(1, typeof opts.batch === "object" && opts.batch.batchSize ? opts.batch.batchSize : 100)
          ),
          wait: typeof opts.batch === "object" && typeof opts.batch.wait === "number" ? opts.batch.wait : 0,
        }
      : null;

    let pendingBatch = [];
    let batchTimer = null;

    const flushBatch = async () => {
      batchTimer = null;
      const items = pendingBatch;
      pendingBatch = [];
      if (items.length === 0) return;

      for (let i = 0; i < items.length; i += batchCfg.batchSize) {
        const chunk = items.slice(i, i + batchCfg.batchSize);
        const body = chunk.map((it) => it.rpcBody);
        try {
          const results = await sendPayload(body, {});
          if (!Array.isArray(results)) {
            const err = new HolosolRpcError("Expected JSON-RPC batch array response", {
              code: -32603,
              data: results,
            });
            for (const item of chunk) item.reject(err);
            continue;
          }
          const byId = new Map(results.map((r) => [r?.id, r]));
          for (const item of chunk) {
            const matched = byId.get(item.rpcBody.id);
            if (!matched) {
              item.reject(new HolosolRpcError(`Missing JSON-RPC batch response for id ${item.rpcBody.id}`));
            } else if (matched.error) {
              item.reject(
                new HolosolRpcError(matched.error.message ?? "JSON-RPC error", {
                  code: matched.error.code ?? -32603,
                  data: matched.error.data,
                })
              );
            } else {
              item.resolve(matched.result);
            }
          }
        } catch (err) {
          for (const item of chunk) item.reject(err);
        }
      }
    };

    const request = async ({ method, params = [] }, reqOpts = {}) => {
      if (!method || typeof method !== "string") {
        throw new HolosolRpcError("JSON-RPC method must be a non-empty string", { code: -32600 });
      }
      await ensureClaimedSession(method);
      const id = nextId++;
      const rpcBody = { jsonrpc: "2.0", id, method, params: params ?? [] };

      if (batchCfg && !reqOpts.skipBatch && !FREE_EVM_PROBE_METHODS.has(method)) {
        return new Promise((resolve, reject) => {
          pendingBatch.push({ rpcBody, resolve, reject });
          if (pendingBatch.length >= batchCfg.batchSize) {
            if (batchTimer) clearTimeout(batchTimer);
            void flushBatch();
          } else if (!batchTimer) {
            batchTimer = setTimeout(() => void flushBatch(), batchCfg.wait);
          }
        });
      }

      const json = await sendPayload(rpcBody, reqOpts);
      if (json?.error) {
        throw new HolosolRpcError(json.error.message ?? "JSON-RPC error", {
          code: json.error.code ?? -32603,
          data: json.error.data,
        });
      }
      return json?.result;
    };

    const key = opts.key ?? `holosol-${resolvedChain.slug}`;
    const name = opts.name ?? `Holosol SuperRPC (${resolvedChain.name})`;

    return {
      config: {
        key,
        name,
        request,
        retryCount,
        retryDelay,
        timeout,
        type: "holosol",
      },
      request,
      value: {
        get url() {
          return currentUrl();
        },
        chain: resolvedChain,
        fetchFn: holosolFetch,
        getSessionToken: () => holosolFetch.getSessionToken(),
        setSessionToken: (tok) => holosolFetch.setSessionToken(tok),
        getLastMeta: () => holosolFetch.getLastMeta(),
        claimSession: async (claimOpts) => {
          const claimed = await claimHolosolSession({
            ...claimOpts,
            baseUrl,
            fetchFn: baseFetch,
          });
          holosolFetch.setSessionToken(claimed.sessionToken);
          return claimed;
        },
      },
    };
  };
}

/**
 * Generate a complete Wagmi v2 `transports` map (`{ [chainId]: Transport }`)
 * for all 13 Holosol EVM chains (or a chosen subset) in one call.
 */
export function createHolosolTransports(options = {}) {
  const { chains = holosolChains, ...sharedOpts } = options;
  const map = {};
  for (const chain of chains) {
    const resolved = resolveEvmChain(chain);
    if (!resolved) {
      throw new Error(`Unknown Holosol EVM chain '${String(chain)}' in createHolosolTransports`);
    }
    map[resolved.id] = holosolTransport({ ...sharedOpts, chain: resolved });
  }
  return map;
}
