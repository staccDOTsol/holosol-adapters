/**
 * FTL Atomic Composer (lp-zap v4) Client Adapter.
 *
 * Connects DeFi bots to https://ftl.holosol.xyz (37 indexed Solana LP DEXs +
 * mainnet atomic lp-zap v4 program ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ, 1 bp fee, 0 custody).
 * Every builder returns unsigned v0 transactions; bots sign locally with zero custody risk.
 */

export const FTL_BASE_URL = "https://ftl.holosol.xyz";
export const FTL_LP_ZAP_PROGRAM_ID = "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ";
export const FTL_COMPOSER_FEE_BPS = 1;

const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function assertBase58Pubkey(value, label) {
  if (typeof value !== "string" || !BASE58_PUBKEY_RE.test(value.trim())) {
    throw new Error(`${label} must be a valid base58 Solana public key`);
  }
  return value.trim();
}

/**
 * Verify that an unsigned transaction built by FTL Composer still has a fresh blockhash
 * before a bot signs and broadcasts it.
 */
export function isBlockhashFresh(buildResult, nowMs = Date.now(), minRemainingMs = 5_000) {
  const expiresAt = Number(buildResult?.expiresAtMs ?? 0);
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return false;
  return expiresAt - nowMs >= minRemainingMs;
}

/**
 * Create a client for FTL /api/composer and the 37-DEX Solana LP firehose.
 */
export function createFtlComposerClient({
  baseUrl = FTL_BASE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetchImpl is required");
  }
  const cleanBase = String(baseUrl).replace(/\/+$/, "");

  async function requestJson(path, { method = "GET", body = undefined } = {}) {
    const res = await fetchImpl(`${cleanBase}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || data?.message || `HTTP ${res.status}`;
      const err = new Error(`FTL ${method} ${path} failed (${res.status}): ${msg}`);
      err.status = res.status;
      err.details = data;
      throw err;
    }
    return data;
  }

  return {
    baseUrl: cleanBase,
    programId: FTL_LP_ZAP_PROGRAM_ID,
    feeBps: FTL_COMPOSER_FEE_BPS,

    /** GET /api/composer/health: verify live lp-zap v4 programId, feeBps, and 37 recognized DEXs */
    health() {
      return requestJson("/api/composer/health");
    },

    /** GET /api/venues/solana: all 37 indexed Solana LP DEX venues + program IDs */
    venues() {
      return requestJson("/api/venues/solana");
    },

    /** GET /api/feed: live Solana LP firehose events (optional venue slug filter, e.g. meteora-dlmm, orca) */
    feed({ chain = "solana", venue = null, limit = 50 } = {}) {
      const qs = new URLSearchParams({ chain, limit: String(limit) });
      if (venue) qs.set("venue", String(venue));
      return requestJson(`/api/feed?${qs.toString()}`);
    },

    /** GET /api/leaderboard/wallets: active Solana LP wallets */
    leaderboardWallets({ chain = "solana" } = {}) {
      return requestJson(`/api/leaderboard/wallets?chain=${encodeURIComponent(chain)}`);
    },

    /** GET /api/composer/idl/:program: fetch shipped or on-chain Anchor IDL */
    getIdl(programId) {
      const clean = assertBase58Pubkey(programId, "programId");
      return requestJson(`/api/composer/idl/${encodeURIComponent(clean)}`);
    },

    /** POST /api/composer/learn/:program: run FTL greedy parallel on-chain program researcher */
    learnProgram(programId) {
      const clean = assertBase58Pubkey(programId, "programId");
      return requestJson(`/api/composer/learn/${encodeURIComponent(clean)}`, {
        method: "POST",
        body: {},
      });
    },

    /** POST /api/composer/intent: optimistic intent planner + live mainnet simulateTransaction */
    planIntent({ intent, payer }) {
      if (!intent || typeof intent !== "string" || !intent.trim()) {
        throw new Error("intent string is required");
      }
      const cleanPayer = assertBase58Pubkey(payer, "payer");
      return requestJson("/api/composer/intent", {
        method: "POST",
        body: { intent: intent.trim(), payer: cleanPayer },
      });
    },

    /**
     * POST /api/composer/yolo: multi-attempt build + mainnet simulate loop returning an unsigned v0 tx
     * wrapped through lp-zap v4 (ETZVHjJs...) with fresh blockhash timestamps.
     */
    yolo({ intent, payer }) {
      if (!intent || typeof intent !== "string" || !intent.trim()) {
        throw new Error("intent string is required");
      }
      const cleanPayer = assertBase58Pubkey(payer, "payer");
      return requestJson("/api/composer/yolo", {
        method: "POST",
        body: { intent: intent.trim(), payer: cleanPayer },
      });
    },

    /**
     * POST /api/composer/tx/batch: compose multiple Solana instructions atomically via mainnet lp-zap v4.
     * Guards against self-composition of ETZVHjJs... before hitting the network.
     */
    composeBatch({ payer, instructions, compose = {} }) {
      const cleanPayer = assertBase58Pubkey(payer, "payer");
      if (!Array.isArray(instructions) || instructions.length === 0) {
        throw new Error("instructions array must contain at least one instruction");
      }
      for (let i = 0; i < instructions.length; i++) {
        const ix = instructions[i];
        if (!ix || typeof ix !== "object") {
          throw new Error(`instructions[${i}] must be an object`);
        }
        if (String(ix.programId ?? "").trim() === FTL_LP_ZAP_PROGRAM_ID) {
          throw new Error("Self-composition of lp-zap program (ETZVHjJs...) is disallowed");
        }
      }
      return requestJson("/api/composer/tx/batch", {
        method: "POST",
        body: {
          payer: cleanPayer,
          instructions,
          compose,
        },
      });
    },

    isBlockhashFresh,
  };
}
