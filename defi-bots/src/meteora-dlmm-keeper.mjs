/**
 * Meteora DLMM Keeper Adapter for Holosol SuperRPC + FTL Atomic Composer (lp-zap v4).
 *
 * Replaces Helius / QuickNode in Meteora DLMM keepers (LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo):
 *   - 10,000-key single-call `getMultipleAccounts` for lbPair + binArray + position snapshots (100x vs 100 cap)
 *   - $0 incremental RPC Meteora DLMM live LP firehose via FTL /api/feed?venue=meteora-dlmm
 *   - Atomic rebalance / claim-and-redeposit via FTL /api/composer/tx/batch (lp-zap v4 ETZVHjJs...)
 */

import {
  createHolosolConnectionOptions,
  createHolosolJsonRpcClient,
} from "./holosol-transport.mjs";
import { createFtlComposerClient } from "./ftl-composer.mjs";

export const METEORA_DLMM_PROGRAM_ID = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
export const METEORA_DLMM_VENUE_SLUG = "meteora-dlmm";

/**
 * Drop-in @solana/web3.js Connection config for `@meteora-ag/dlmm` `DLMM.create(connection, poolPubkey)`.
 */
export function createMeteoraConnectionConfig(options = {}) {
  return createHolosolConnectionOptions({
    commitment: options.commitment ?? "confirmed",
    ...options,
  });
}

/**
 * Pure Meteora DLMM range & rebalance evaluator.
 * Determines whether a keeper position is in-range, near-edge, or out-of-range
 * and computes new centered bin bounds preserving the position's bin width.
 */
export function evaluateDlmmRebalance({
  activeBinId,
  lowerBinId,
  upperBinId,
  triggerBufferBins = 2,
}) {
  if (
    !Number.isInteger(activeBinId) ||
    !Number.isInteger(lowerBinId) ||
    !Number.isInteger(upperBinId) ||
    lowerBinId > upperBinId
  ) {
    throw new Error("activeBinId, lowerBinId, and upperBinId must be integers with lowerBinId <= upperBinId");
  }

  const width = upperBinId - lowerBinId;
  const halfLeft = Math.floor(width / 2);
  const halfRight = width - halfLeft;
  const recommendedLowerBinId = activeBinId - halfLeft;
  const recommendedUpperBinId = activeBinId + halfRight;

  if (activeBinId < lowerBinId) {
    return {
      status: "out-of-range",
      shouldRebalance: true,
      direction: "below",
      distanceToEdge: lowerBinId - activeBinId,
      width,
      recommendedLowerBinId,
      recommendedUpperBinId,
    };
  }

  if (activeBinId > upperBinId) {
    return {
      status: "out-of-range",
      shouldRebalance: true,
      direction: "above",
      distanceToEdge: activeBinId - upperBinId,
      width,
      recommendedLowerBinId,
      recommendedUpperBinId,
    };
  }

  const distLower = activeBinId - lowerBinId;
  const distUpper = upperBinId - activeBinId;
  const distanceToEdge = Math.min(distLower, distUpper);
  const nearEdge = distanceToEdge <= Math.max(0, triggerBufferBins);

  return {
    status: nearEdge ? "near-edge" : "in-range",
    shouldRebalance: nearEdge,
    direction: distLower <= distUpper ? "lower-edge" : "upper-edge",
    distanceToEdge,
    width,
    recommendedLowerBinId,
    recommendedUpperBinId,
  };
}

/**
 * Create a Meteora DLMM Keeper adapter powered by Holosol SuperRPC + FTL Composer.
 */
export function createMeteoraDlmmKeeper({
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
    programId: METEORA_DLMM_PROGRAM_ID,
    venue: METEORA_DLMM_VENUE_SLUG,
    rpc,
    ftl,
    evaluateDlmmRebalance,

    /**
     * Fetch up to 10,000 lbPair, binArray, and position accounts in ONE Holosol RPC call
     * (vs 100-key limit on Helius / QuickNode).
     */
    async batchFetchPoolAndBinArrays(pubkeys, { commitment = "confirmed", encoding = "base64" } = {}) {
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

    /** Read live Meteora DLMM LP events from FTL 37-DEX firehose at $0 incremental RPC cost */
    watchMeteoraFeed({ limit = 50 } = {}) {
      return ftl.feed({ chain: "solana", venue: METEORA_DLMM_VENUE_SLUG, limit });
    },

    /** Fetch Meteora DLMM IDL or on-chain learned recipe via FTL Composer */
    getProgramIdl() {
      return ftl.getIdl(METEORA_DLMM_PROGRAM_ID);
    },

    /**
     * Compose claim-fee + remove-liquidity + swap + add-liquidity instructions into ONE
     * atomic unsigned v0 transaction through mainnet lp-zap v4 (ETZVHjJs...).
     */
    composeAtomicRebalance({ payer, instructions, compose = {} }) {
      return ftl.composeBatch({ payer, instructions, compose });
    },
  };
}
