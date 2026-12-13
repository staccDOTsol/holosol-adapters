/**
 * Jupiter v6 Swap Bot Adapter for Holosol SuperRPC.
 *
 * Replaces Helius / QuickNode RPC, Helius priority-fee endpoints, and 256-sig confirmation polling
 * with Holosol SuperRPC (x402 v2 OR Zero-SDK /s/<token> plain URL + 10,000-sig getSignatureStatuses).
 */

import {
  createHolosolConnectionOptions,
  createHolosolJsonRpcClient,
} from "./holosol-transport.mjs";

export const JUPITER_V6_PROGRAM_ID = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
export const DEFAULT_JUPITER_API_URL = "https://lite-api.jup.ag/swap/v1";

/**
 * Drop-in @solana/web3.js Connection factory options for any existing Jupiter swap bot.
 * Supports both Zero-SDK `sessionToken` (/s/<token>) and x402 v2 `payHandler`.
 */
export function createJupiterConnectionConfig(options = {}) {
  return createHolosolConnectionOptions({
    commitment: options.commitment ?? "confirmed",
    ...options,
  });
}

/**
 * Compute percentile priority fee from Solana `getRecentPrioritizationFees` entries
 * (direct drop-in replacement for Helius `getPriorityFeeEstimate`).
 */
export function computePriorityFeePercentile(entries, {
  percentile = 75,
  minMicroLamports = 1_000,
  maxMicroLamports = 250_000,
} = {}) {
  const fees = (Array.isArray(entries) ? entries : [])
    .map((e) => Number(e?.prioritizationFee ?? 0))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);

  if (fees.length === 0) return minMicroLamports;

  const pct = Math.min(100, Math.max(0, Number(percentile)));
  const index = Math.min(fees.length - 1, Math.floor((pct / 100) * (fees.length - 1)));
  const picked = fees[index];
  return Math.min(maxMicroLamports, Math.max(minMicroLamports, Math.round(picked)));
}

/**
 * Create a Jupiter v6 swap bot adapter backed by Holosol SuperRPC.
 */
export function createJupiterSwapBot({
  rpcClient = null,
  jupiterApiUrl = DEFAULT_JUPITER_API_URL,
  fetchImpl = globalThis.fetch,
  defaultSlippageBps = 50,
  maxPriorityFeeMicroLamports = 250_000,
  ...transportOptions
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetchImpl is required");
  }
  const rpc =
    rpcClient ??
    createHolosolJsonRpcClient({
      chain: "solana",
      fetchImpl,
      ...transportOptions,
    });
  const cleanJupUrl = String(jupiterApiUrl).replace(/\/+$/, "");

  return {
    programId: JUPITER_V6_PROGRAM_ID,
    rpc,

    /** Fetch a Jupiter swap quote */
    async getQuote({
      inputMint,
      outputMint,
      amount,
      slippageBps = defaultSlippageBps,
      onlyDirectRoutes = false,
      restrictIntermediateTokens = true,
    }) {
      if (!inputMint || !outputMint || amount === undefined || amount === null) {
        throw new Error("inputMint, outputMint, and amount are required for Jupiter quote");
      }
      const qs = new URLSearchParams({
        inputMint: String(inputMint),
        outputMint: String(outputMint),
        amount: String(amount),
        slippageBps: String(slippageBps),
        onlyDirectRoutes: String(Boolean(onlyDirectRoutes)),
        restrictIntermediateTokens: String(Boolean(restrictIntermediateTokens)),
      });
      const res = await fetchImpl(`${cleanJupUrl}/quote?${qs.toString()}`, {
        headers: { Accept: "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(`Jupiter quote failed (${res.status}): ${data?.error ?? "unknown error"}`);
      }
      return data;
    },

    /**
     * Estimate priority fee using standard Holosol `getRecentPrioritizationFees`
     * (replaces proprietary Helius Priority Fee API).
     */
    async estimatePriorityFee({
      writableAccounts = [],
      percentile = 75,
      minMicroLamports = 1_000,
      maxMicroLamports = maxPriorityFeeMicroLamports,
    } = {}) {
      const entries = await rpc.request("getRecentPrioritizationFees", [writableAccounts]);
      const microLamports = computePriorityFeePercentile(entries, {
        percentile,
        minMicroLamports,
        maxMicroLamports,
      });
      return {
        microLamports,
        sampleCount: Array.isArray(entries) ? entries.length : 0,
        percentile,
      };
    },

    /** Request an unsigned versioned swap transaction from Jupiter Swap API */
    async buildSwapTransaction({
      quoteResponse,
      userPublicKey,
      wrapAndUnwrapSol = true,
      dynamicComputeUnitLimit = true,
      prioritizationFeeLamports = "auto",
    }) {
      if (!quoteResponse || !userPublicKey) {
        throw new Error("quoteResponse and userPublicKey are required");
      }
      const res = await fetchImpl(`${cleanJupUrl}/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          quoteResponse,
          userPublicKey,
          wrapAndUnwrapSol,
          dynamicComputeUnitLimit,
          prioritizationFeeLamports,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(`Jupiter swap build failed (${res.status}): ${data?.error ?? "unknown error"}`);
      }
      return data;
    },

    /** Simulate a base64 v0 transaction on Holosol SuperRPC before signing or submitting */
    async simulateSwap(txBase64, { commitment = "confirmed", sigVerify = false } = {}) {
      if (!txBase64 || typeof txBase64 !== "string") {
        throw new Error("txBase64 string is required for simulation");
      }
      const result = await rpc.request("simulateTransaction", [
        txBase64,
        {
          encoding: "base64",
          commitment,
          sigVerify,
          replaceRecentBlockhash: !sigVerify,
        },
      ]);
      const value = result?.value ?? result ?? {};
      return {
        ok: value.err === null || value.err === undefined,
        err: value.err ?? null,
        unitsConsumed: value.unitsConsumed ?? 0,
        logs: value.logs ?? [],
      };
    },

    /**
     * Poll up to 10,000 transaction signatures in ONE Holosol `getSignatureStatuses` call
     * (vs 256 cap on Helius / QuickNode = ~39x fewer RPC calls for active swap bots).
     */
    async batchCheckConfirmations(signatures, { searchTransactionHistory = true } = {}) {
      const result = await rpc.getSignatureStatuses(signatures, { searchTransactionHistory });
      const values = result?.value ?? [];
      return signatures.map((signature, i) => {
        const status = values[i] ?? null;
        return {
          signature,
          confirmed: Boolean(
            status &&
              status.err === null &&
              (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized"),
          ),
          confirmationStatus: status?.confirmationStatus ?? null,
          slot: status?.slot ?? null,
          err: status?.err ?? null,
        };
      });
    },

    /** Fetch fresh blockhash for signing */
    getLatestBlockhash(commitment = "confirmed") {
      return rpc.request("getLatestBlockhash", [{ commitment }]);
    },

    /** Explicit signed transaction submitter (only broadcasts when called by user bot) */
    sendSignedTransaction(signedTxBase64, { skipPreflight = false, maxRetries = 3 } = {}) {
      if (!signedTxBase64 || typeof signedTxBase64 !== "string") {
        throw new Error("signedTxBase64 is required");
      }
      return rpc.request("sendTransaction", [
        signedTxBase64,
        {
          encoding: "base64",
          skipPreflight,
          maxRetries,
          preflightCommitment: "confirmed",
        },
      ]);
    },
  };
}
