import {
  FTL_LP_ZAP_PROGRAM_ID,
  HOLOSOL_DEFAULT_FTL_URL,
  normalizeBaseUrl,
} from "./chains.mjs";

const SAFE_VENUE_RE = /^[a-z0-9_-]{1,64}$/i;

async function safeParseJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { rawText: text };
  }
}

export class FtlClient {
  constructor(options = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl, HOLOSOL_DEFAULT_FTL_URL);
    this.timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 15000;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.lpZapProgramId = FTL_LP_ZAP_PROGRAM_ID;
  }

  async _request(path, options = {}) {
    if (typeof this.fetchImpl !== "function") {
      throw new Error("No fetch implementation available");
    }
    const url = `${this.baseUrl}${path}`;
    const signal =
      options.signal ?? (AbortSignal.timeout ? AbortSignal.timeout(this.timeoutMs) : undefined);
    const response = await this.fetchImpl(url, {
      method: options.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers ?? {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal,
    });
    const data = await safeParseJson(response);
    return {
      ok: response.ok,
      status: response.status,
      url,
      data,
      error: response.ok
        ? null
        : data?.error?.message ?? data?.error ?? `FTL request failed with HTTP ${response.status}`,
    };
  }

  async getStatus() {
    return this._request("/api/status");
  }

  async getVenues() {
    return this._request("/api/venues/solana");
  }

  async getFeed(options = {}) {
    const params = new URLSearchParams();
    params.set("chain", options.chain ?? "solana");
    const limit = Math.max(1, Math.min(200, Number(options.limit) || 20));
    params.set("limit", String(limit));
    if (options.venue) {
      const venue = String(options.venue).trim().toLowerCase();
      if (!SAFE_VENUE_RE.test(venue)) {
        throw new Error(`Invalid FTL venue slug "${options.venue}"`);
      }
      params.set("venue", venue);
    }
    return this._request(`/api/feed?${params.toString()}`);
  }

  async getHotTokens(options = {}) {
    const params = new URLSearchParams();
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 10));
    params.set("limit", String(limit));
    return this._request(`/api/tokens/hot?${params.toString()}`);
  }

  async getWalletLeaderboard(options = {}) {
    const params = new URLSearchParams();
    params.set("chain", options.chain ?? "solana");
    if (options.limit) {
      params.set("limit", String(Math.max(1, Math.min(100, Number(options.limit)))));
    }
    return this._request(`/api/leaderboard/wallets?${params.toString()}`);
  }

  async getComposerHealth() {
    return this._request("/api/composer/health");
  }

  async getQuote(query = {}) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") {
        params.set(k, String(v));
      }
    }
    const qs = params.toString();
    return this._request(qs ? `/api/solana/quote?${qs}` : "/api/solana/quote");
  }

  async planZap(body) {
    if (!body || typeof body !== "object") {
      throw new Error("planZap requires a request body object");
    }
    return this._request("/api/solana/zap/plan", { method: "POST", body });
  }

  async planComposerIntent(body) {
    if (!body || typeof body !== "object") {
      throw new Error("planComposerIntent requires a request body object");
    }
    return this._request("/api/composer/intent", { method: "POST", body });
  }
}
