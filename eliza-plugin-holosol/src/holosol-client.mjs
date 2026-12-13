import {
  HOLOSOL_CHAINS,
  HOLOSOL_DEFAULT_BASE_URL,
  HOLOSOL_TREASURY,
  buildAllSessionUrls,
  buildRpcUrl,
  normalizeBaseUrl,
  requireChain,
  validateSessionToken,
} from "./chains.mjs";
import {
  encodePaymentSignature,
  extractHolosolMeta,
  parsePaymentRequired,
  selectPaymentOption,
} from "./x402.mjs";

const MAX_BATCH_SIZE = 500;

async function safeParseJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { rawText: text };
  }
}

function extractTokenFromClaimResponse(data) {
  if (!data || typeof data !== "object") return null;
  if (typeof data.token === "string" && data.token.trim()) return data.token.trim();
  if (typeof data.sessionToken === "string" && data.sessionToken.trim()) {
    return data.sessionToken.trim();
  }
  const urlCandidate = data.sessionUrl || data.solanaUrl || data.url || data.rpcUrl;
  if (typeof urlCandidate === "string") {
    const match = urlCandidate.match(/\/s\/([^/?#]+)/);
    if (match?.[1]) return match[1];
  }
  return null;
}

export class HolosolClient {
  constructor(options = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl, HOLOSOL_DEFAULT_BASE_URL);
    this.sessionToken = options.sessionToken ? validateSessionToken(options.sessionToken) : null;
    this.paymentSigner = typeof options.paymentSigner === "function" ? options.paymentSigner : null;
    this.autoPay = options.autoPay !== false;
    this.paymentPreferences = options.paymentPreferences ?? {};
    this.timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 20000;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.defaultHeaders = { ...(options.headers ?? {}) };
    this._rpcId = 1;

    this.lastCreditsRemaining = null;
    this.lastTrialRemaining = null;
    this.lastPaymentReceipt = null;
    this.lastClaim = null;
  }

  setSessionToken(token) {
    this.sessionToken = token ? validateSessionToken(token) : null;
    return this.sessionToken;
  }

  getSessionUrls() {
    if (!this.sessionToken) return null;
    return buildAllSessionUrls(this.sessionToken, this.baseUrl);
  }

  getRpcUrl(chainInput, options = {}) {
    return buildRpcUrl(chainInput, {
      baseUrl: this.baseUrl,
      sessionToken:
        options.sessionToken !== undefined ? options.sessionToken : this.sessionToken,
    });
  }

  _updateMeta(meta) {
    if (meta.creditsRemaining !== null) this.lastCreditsRemaining = meta.creditsRemaining;
    if (meta.trialRemaining !== null) this.lastTrialRemaining = meta.trialRemaining;
    if (meta.paymentReceipt !== null) this.lastPaymentReceipt = meta.paymentReceipt;
  }

  async _fetchJson(url, init = {}) {
    if (typeof this.fetchImpl !== "function") {
      throw new Error("No fetch implementation available");
    }
    const headers = {
      Accept: "application/json",
      ...this.defaultHeaders,
      ...(init.headers ?? {}),
    };
    const signal = init.signal ?? (AbortSignal.timeout ? AbortSignal.timeout(this.timeoutMs) : undefined);
    const response = await this.fetchImpl(url, { ...init, headers, signal });
    const body = await safeParseJson(response);
    const meta = extractHolosolMeta(response);
    this._updateMeta(meta);
    return { response, body, meta };
  }

  async claimSession(input = {}) {
    const chain = requireChain(input.chain ?? "solana");
    const rawHash = (input.txHash ?? input.txSig ?? input.signature ?? "").trim();
    if (!rawHash || /\s/.test(rawHash)) {
      throw new Error("claimSession requires a valid non-empty txSig or txHash without whitespace");
    }
    if (chain.family === "evm" && !/^0x[0-9a-fA-F]{64}$/.test(rawHash)) {
      throw new Error(`Invalid EVM txHash for ${chain.slug}: expected 0x followed by 64 hex chars`);
    }

    const payload =
      chain.family === "solana"
        ? { chain: chain.slug, txSig: rawHash }
        : { chain: chain.slug, txHash: rawHash };

    const claimUrl = `${this.baseUrl}/x402/claim`;
    const { response, body, meta } = await this._fetchJson(claimUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errMsg =
        body?.error?.message ??
        body?.error ??
        body?.message ??
        `Claim failed with HTTP ${response.status}`;
      return {
        ok: false,
        status: response.status,
        chain: chain.slug,
        claimUrl,
        error: String(errMsg),
        meta,
        raw: body,
      };
    }

    const token = extractTokenFromClaimResponse(body);
    if (!token) {
      return {
        ok: false,
        status: response.status,
        chain: chain.slug,
        claimUrl,
        error: "Claim succeeded but no session token was returned in response",
        meta,
        raw: body,
      };
    }

    const validatedToken = this.setSessionToken(token);
    const urls = buildAllSessionUrls(validatedToken, this.baseUrl);
    const credits =
      typeof body?.credits === "number"
        ? body.credits
        : typeof body?.creditsGranted === "number"
          ? body.creditsGranted
          : meta.creditsRemaining;
    if (typeof credits === "number" && Number.isFinite(credits)) {
      this.lastCreditsRemaining = credits;
    }

    const result = {
      ok: true,
      status: response.status,
      chain: chain.slug,
      txRef: rawHash,
      token: validatedToken,
      credits: credits ?? null,
      usdValue: body?.usdValue ?? body?.usd ?? null,
      asset: body?.asset ?? body?.symbol ?? null,
      solanaUrl: urls.solana,
      evmUrls: urls.evm,
      sessionUrl: chain.family === "solana" ? urls.solana : urls.evm[chain.slug],
      meta,
      raw: body,
    };
    this.lastClaim = result;
    return result;
  }

  async _sendRpcPayload(chain, payload, options = {}) {
    const activeToken =
      options.sessionToken !== undefined ? options.sessionToken : this.sessionToken;
    const url = buildRpcUrl(chain, {
      baseUrl: this.baseUrl,
      sessionToken: activeToken,
    });
    const reqHeaders = {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    };
    if (options.force402) {
      reqHeaders["X-Holosol-Force-402"] = "1";
    }

    const first = await this._fetchJson(url, {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify(payload),
    });

    if (first.response.status !== 402) {
      const paidVia = activeToken
        ? "session"
        : first.meta.trialRemaining !== null
          ? "free-trial"
          : "free-probe";
      return {
        ok: first.response.ok && !first.body?.error,
        paymentRequired: false,
        paidVia,
        status: first.response.status,
        chain: chain.slug,
        url,
        body: first.body,
        meta: first.meta,
      };
    }

    const requirement = parsePaymentRequired(first.response, first.body);
    const signer = options.paymentSigner ?? this.paymentSigner;
    const shouldAutoPay = options.autoPay !== undefined ? options.autoPay : this.autoPay;

    if (signer && shouldAutoPay && requirement && requirement.accepts.length > 0) {
      const selectedOption = selectPaymentOption(
        requirement,
        options.paymentPreferences ?? this.paymentPreferences
      );
      const retryUrl = buildRpcUrl(chain, {
        baseUrl: this.baseUrl,
        sessionToken: null,
      });
      const signed = await signer({
        paymentRequired: requirement,
        selectedOption,
        chain,
        payload,
        requestUrl: retryUrl,
      });

      if (signed) {
        const paymentSigHeader = encodePaymentSignature(signed);
        const retryHeaders = {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": paymentSigHeader,
          ...(options.headers ?? {}),
        };
        const retry = await this._fetchJson(retryUrl, {
          method: "POST",
          headers: retryHeaders,
          body: JSON.stringify(payload),
        });
        const retryRequirement =
          retry.response.status === 402
            ? parsePaymentRequired(retry.response, retry.body)
            : null;
        return {
          ok: retry.response.ok && !retry.body?.error,
          paymentRequired: retry.response.status === 402,
          paidVia: retry.response.ok ? "x402" : "x402-rejected",
          status: retry.response.status,
          chain: chain.slug,
          url: retryUrl,
          body: retry.body,
          meta: retry.meta,
          requirement: retryRequirement,
          selectedOption,
        };
      }
    }

    return {
      ok: false,
      paymentRequired: true,
      paidVia: null,
      status: 402,
      chain: chain.slug,
      url,
      body: first.body,
      meta: first.meta,
      requirement,
      zeroSdkClaimUrl: `${this.baseUrl}/x402/claim`,
      treasury: HOLOSOL_TREASURY,
    };
  }

  async rpc(chainInput, method, params = [], options = {}) {
    const chain = requireChain(chainInput);
    if (typeof method !== "string" || !method.trim()) {
      throw new Error("RPC method must be a non-empty string");
    }
    const id = options.id ?? this._rpcId++;
    const payload = {
      jsonrpc: "2.0",
      id,
      method: method.trim(),
      params: params ?? [],
    };
    const res = await this._sendRpcPayload(chain, payload, options);
    return {
      ok: res.ok,
      paymentRequired: res.paymentRequired,
      paidVia: res.paidVia,
      status: res.status,
      chain: res.chain,
      method: payload.method,
      url: res.url,
      result: res.body?.result ?? null,
      rpcError: res.body?.error ?? null,
      requirement: res.requirement ?? null,
      selectedOption: res.selectedOption ?? null,
      zeroSdkClaimUrl: res.zeroSdkClaimUrl ?? `${this.baseUrl}/x402/claim`,
      treasury: res.treasury ?? null,
      meta: res.meta,
    };
  }

  async rpcBatch(chainInput, calls, options = {}) {
    const chain = requireChain(chainInput);
    if (!Array.isArray(calls) || calls.length === 0) {
      throw new Error("rpcBatch requires a non-empty array of calls");
    }
    if (calls.length > MAX_BATCH_SIZE) {
      throw new Error(`rpcBatch supports up to ${MAX_BATCH_SIZE} calls per batch (got ${calls.length})`);
    }
    const payload = calls.map((call, idx) => ({
      jsonrpc: "2.0",
      id: call.id ?? this._rpcId + idx,
      method: call.method,
      params: call.params ?? [],
    }));
    this._rpcId += calls.length;

    const res = await this._sendRpcPayload(chain, payload, options);
    const results = Array.isArray(res.body) ? res.body : null;
    return {
      ok: res.ok && Array.isArray(results),
      paymentRequired: res.paymentRequired,
      paidVia: res.paidVia,
      status: res.status,
      chain: res.chain,
      url: res.url,
      results,
      requirement: res.requirement ?? null,
      meta: res.meta,
    };
  }

  async probeChain(chainInput) {
    const chain = requireChain(chainInput);
    return this.rpc(chain.slug, chain.freeProbeMethod, [], { autoPay: false });
  }

  async getDiscovery() {
    const url = `${this.baseUrl}/.well-known/x402.json`;
    const { response, body, meta } = await this._fetchJson(url, { method: "GET" });
    return { ok: response.ok, status: response.status, url, data: body, meta };
  }

  async getPricing() {
    const url = `${this.baseUrl}/x402/pricing`;
    const { response, body, meta } = await this._fetchJson(url, { method: "GET" });
    return { ok: response.ok, status: response.status, url, data: body, meta };
  }

  getSummary() {
    return {
      baseUrl: this.baseUrl,
      chainCount: HOLOSOL_CHAINS.length,
      hasSessionToken: Boolean(this.sessionToken),
      hasPaymentSigner: Boolean(this.paymentSigner),
      lastCreditsRemaining: this.lastCreditsRemaining,
      lastTrialRemaining: this.lastTrialRemaining,
      sessionUrls: this.getSessionUrls(),
    };
  }
}
