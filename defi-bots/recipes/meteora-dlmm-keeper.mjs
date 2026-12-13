/**
 * Recipe: Replace Helius / QuickNode in a Meteora DLMM Keeper with Holosol SuperRPC + FTL lp-zap v4.
 *
 * Highlights:
 *   - 10,000-key single-call `getMultipleAccounts` (100x vs Helius/QuickNode 100-key cap)
 *   - $0 incremental RPC Meteora DLMM firehose via FTL /api/feed?venue=meteora-dlmm
 *   - Atomic rebalance composition via FTL /api/composer/tx/batch (ETZVHjJs..., 1 bp, unsigned v0 tx)
 */

import {
  createMeteoraConnectionConfig,
  createMeteoraDlmmKeeper,
} from "../src/index.mjs";

export async function runMeteoraKeeperRecipe({
  sessionToken = process.env.HOLOSOL_SESSION_TOKEN ?? null,
  payHandler = null,
  poolAndBinArrayPubkeys = [],
  activeBinId,
  lowerBinId,
  upperBinId,
  payer = null,
  rebalanceInstructions = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  // Drop-in @meteora-ag/dlmm Connection replacement:
  //   const connection = new Connection(connCfg.endpoint, connCfg.connectionConfig);
  //   const dlmmPool = await DLMM.create(connection, poolPubkey);
  const connCfg = createMeteoraConnectionConfig({
    sessionToken,
    payHandler,
    fetchImpl,
  });

  const keeper = createMeteoraDlmmKeeper({
    sessionToken,
    payHandler,
    fetchImpl,
  });

  const accounts =
    poolAndBinArrayPubkeys.length > 0
      ? await keeper.batchFetchPoolAndBinArrays(poolAndBinArrayPubkeys)
      : [];

  const signal = keeper.evaluateDlmmRebalance({
    activeBinId,
    lowerBinId,
    upperBinId,
    triggerBufferBins: 2,
  });

  let composedTx = null;
  if (signal.shouldRebalance && payer && Array.isArray(rebalanceInstructions) && rebalanceInstructions.length > 0) {
    composedTx = await keeper.composeAtomicRebalance({
      payer,
      instructions: rebalanceInstructions,
      compose: {},
    });
  }

  return {
    rpcEndpoint: connCfg.endpoint,
    mode: keeper.rpc.getState().mode,
    fetchedAccountCount: accounts.length,
    signal,
    composedTx,
  };
}
