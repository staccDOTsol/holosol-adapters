/**
 * Recipe: Replace Helius / QuickNode in an Orca Whirlpool LP Bot with Holosol SuperRPC + FTL lp-zap v4.
 *
 * Works with BOTH:
 *   - Legacy `@orca-so/whirlpools-sdk` (`@solana/web3.js` Connection)
 *   - Modern `@orca-so/whirlpools` (`@solana/kit` RPC URL/transport)
 */

import {
  createOrcaRpcConfig,
  createOrcaWhirlpoolBot,
} from "../src/index.mjs";

export async function runOrcaWhirlpoolRecipe({
  sessionToken = process.env.HOLOSOL_SESSION_TOKEN ?? null,
  payHandler = null,
  whirlpoolAndTickArrayPubkeys = [],
  currentTickIndex,
  tickLowerIndex,
  tickUpperIndex,
  tickSpacing = 64,
  payer = null,
  rebalanceInstructions = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  const rpcCfg = createOrcaRpcConfig({
    sessionToken,
    payHandler,
    fetchImpl,
  });

  const bot = createOrcaWhirlpoolBot({
    sessionToken,
    payHandler,
    fetchImpl,
  });

  const accounts =
    whirlpoolAndTickArrayPubkeys.length > 0
      ? await bot.batchFetchWhirlpoolsAndTickArrays(whirlpoolAndTickArrayPubkeys)
      : [];

  const evaluation = bot.evaluateWhirlpoolPosition({
    currentTickIndex,
    tickLowerIndex,
    tickUpperIndex,
    tickSpacing,
    rebalanceEdgePct: 10,
  });

  let composedTx = null;
  if (evaluation.shouldRebalance && payer && Array.isArray(rebalanceInstructions) && rebalanceInstructions.length > 0) {
    composedTx = await bot.composeAtomicHarvestAndRebalance({
      payer,
      instructions: rebalanceInstructions,
      compose: {},
    });
  }

  return {
    web3Endpoint: rpcCfg.web3.endpoint,
    kitRpcUrl: rpcCfg.kit.rpcUrl,
    mode: rpcCfg.mode,
    fetchedAccountCount: accounts.length,
    evaluation,
    composedTx,
  };
}
