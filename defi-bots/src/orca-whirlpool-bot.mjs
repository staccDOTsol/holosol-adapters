/**
 * Orca Whirlpool LP Bot Adapter for Holosol SuperRPC + FTL Atomic Composer (lp-zap v4).
 *
 * Replaces Helius / QuickNode in Orca Whirlpool CLMM bots (whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc):
 *   - Drop-in configs for BOTH legacy `@orca-so/whirlpools-sdk` (`@solana/web3.js`) and modern `@orca-so/whirlpools` (`@solana/kit`)
 *   - 10,000-key single-call `getMultipleAccounts` for Whirlpool + TickArray + Position prefetching
 *   - Tick-spacing aligned concentrated-liquidity rebalance engine
 *   - $0 incremental RPC Orca LP event feed + atomic lp-zap v4 harvest/rebalance via FTL
 */

import { buildHolosolRpcUrl, HOLOSOL_SOLANA_WS_URL } from "./chains.mjs";
import {
  createHolosolConnectionOptions,
  createHolosolFetch,
  createHolosolJsonRpcClient,
} from "./holosol-transport.mjs";
import { createFtlComposerClient } from "./ftl-composer.mjs";

export const ORCA_WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const ORCA_VENUE_SLUG = "orca";

/**
 * Align any tick index down to the nearest valid tickSpacing multiple.
 */
export function alignTickToSpacing(tickIndex, tickSpacing) {
  if (!Number.isInteger(tickIndex) || !Number.isInteger(tickSpacing) || tickSpacing <= 0) {
    throw new Error("tickIndex must be an integer and tickSpacing must be a positive integer");
  }
  return Math.floor(tickIndex / tickSpacing) * tickSpacing;
}

/**
 * Drop-in RPC configuration for BOTH Orca SDK generations:
 *   - `web3`: `{ endpoint, connectionConfig }` for `@orca-so/whirlpools-sdk` + `@solana/web3.js`
 *   - `kit`: `{ rpcUrl, wsUrl, fetch }` for `@orca-so/whirlpools` + `@solana/kit`
 */
export function createOrcaRpcConfig(options = {}) {
  const web3 = createHolosolConnectionOptions({
    commitment: options.commitment ?? "confirmed",
    ...options,
  });
  const rpcUrl = buildHolosolRpcUrl("solana", {
    baseUrl: options.baseUrl,
    sessionToken: options.sessionToken,
  });
  const kitFetch = createHolosolFetch({ ...options, chain: "solana" });

  return {
    mode: options.sessionToken ? "zero-sdk-session" : "x402-v2",
    web3,
    kit: {
      rpcUrl,
      wsUrl: options.wsEndpoint ?? HOLOSOL_SOLANA_WS_URL,
      fetch: kitFetch,
    },
  };
}

/**
 * Evaluate an Orca Whirlpool concentrated liquidity position against currentTickIndex.
 * Computes range utilization, edge proximity, and tickSpacing-aligned rebalance bounds.
 */
export function evaluateWhirlpoolPosition({
  currentTickIndex,
  tickLowerIndex,
  tickUpperIndex,
  tickSpacing,
  rebalanceEdgePct = 10,
}) {
  if (
    !Number.isInteger(currentTickIndex) ||
    !Number.isInteger(tickLowerIndex) ||
    !Number.isInteger(tickUpperIndex) ||
    !Number.isInteger(tickSpacing) ||
    tickSpacing <= 0 ||
    tickLowerIndex >= tickUpperIndex
  ) {
    throw new Error("Invalid Whirlpool tick bounds or tickSpacing");
  }

  const width = tickUpperIndex - tickLowerIndex;
  const alignedWidth = Math.max(tickSpacing * 2, Math.round(width / tickSpacing) * tickSpacing);
  const halfSteps = Math.max(1, Math.floor(alignedWidth / (2 * tickSpacing)));
  const centerAligned = alignTickToSpacing(currentTickIndex, tickSpacing);
  const recommendedTickLower = centerAligned - halfSteps * tickSpacing;
  const recommendedTickUpper = centerAligned + halfSteps * tickSpacing;

  if (currentTickIndex < tickLowerIndex) {
    return {
      status: "out-of-range",
      shouldRebalance: true,
      side: "below",
      positionRatio: 0,
      recommendedTickLower,
      recommendedTickUpper,
    };
  }

  if (currentTickIndex >= tickUpperIndex) {
    return {
      status: "out-of-range",
      shouldRebalance: true,
      side: "above",
      positionRatio: 1,
      recommendedTickLower,
      recommendedTickUpper,
    };
  }

  const positionRatio = (currentTickIndex - tickLowerIndex) / width;
  const edgeFraction = Math.min(0.49, Math.max(0, Number(rebalanceEdgePct) / 100));
  const nearEdge = positionRatio <= edgeFraction || positionRatio >= 1 - edgeFraction;

  return {
    status: nearEdge ? "near-edge" : "in-range",
    shouldRebalance: nearEdge,
    side: positionRatio < 0.5 ? "lower-half" : "upper-half",
    positionRatio: Number(positionRatio.toFixed(4)),
    recommendedTickLower,
    recommendedTickUpper,
  };
}

/**
 * Create an Orca Whirlpool LP Bot adapter backed by Holosol SuperRPC + FTL Composer.
 */
export function createOrcaWhirlpoolBot({
  rpcClient = null,
  ftlClient = null,
  ftlBaseUrl = undefined,
  fetchImpl = globalThis.fetch,
  ...transportOptions
} = {}) {
  const rpc =
    rpcClient ??
    createHolosolJsonRpcClient({
      chain: "solana",
      fetchImpl,
      ...transportOptions,
    });
  const ftl =
    ftlClient ??
    createFtlComposerClient({
      ...(ftlBaseUrl ? { baseUrl: ftlBaseUrl } : {}),
      fetchImpl,
    });

  return {
    programId: ORCA_WHIRLPOOL_PROGRAM_ID,
    venue: ORCA_VENUE_SLUG,
    rpc,
    ftl,
    alignTickToSpacing,
    evaluateWhirlpoolPosition,

    /**
     * Prefetch up to 10,000 Whirlpool, TickArray, and Position accounts in ONE RPC call
     * (100x over Helius / QuickNode 100-key limit).
     */
    async batchFetchWhirlpoolsAndTickArrays(pubkeys, { commitment = "confirmed", encoding = "base64" } = {}) {
      const result = await rpc.getMultipleAccounts(pubkeys, { commitment, encoding });
      const accounts = result?.value ?? [];
      return pubkeys.map((pubkey, i) => ({
        pubkey,
        exists: accounts[i] !== null && accounts[i] !== undefined,
        lamports: accounts[i]?.lamports ?? 0,
        owner: accounts[i]?.owner ?? null,
        data: accounts[i]?.data ?? null,
      }));
    },

    /** Stream live Orca Whirlpool LP events from FTL firehose at $0 incremental RPC cost */
    watchOrcaFeed({ limit = 50 } = {}) {
      return ftl.feed({ chain: "solana", venue: ORCA_VENUE_SLUG, limit });
    },

    /** Compose harvest + swap + reopen position atomically via FTL lp-zap v4 (ETZVHjJs...) */
    composeAtomicHarvestAndRebalance({ payer, instructions, compose = {} }) {
      return ftl.composeBatch({ payer, instructions, compose });
    },
  };
}
