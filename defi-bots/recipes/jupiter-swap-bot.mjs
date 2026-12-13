/**
 * Recipe: Replace Helius / QuickNode in a Jupiter v6 Swap Bot with Holosol SuperRPC.
 *
 * Supports BOTH:
 *   - Zero-SDK Plain URL: set HOLOSOL_SESSION_TOKEN (from POST https://holosol.xyz/x402/claim)
 *   - x402 v2 Per-Call: pass a payHandler (PayAI / Kobaru / Ultravioleta 0 SOL gas)
 */

import {
  claimHolosolSession,
  createJupiterConnectionConfig,
  createJupiterSwapBot,
} from "../src/index.mjs";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export async function runJupiterSwapRecipe({
  sessionToken = process.env.HOLOSOL_SESSION_TOKEN ?? null,
  claimTxSig = process.env.HOLOSOL_CLAIM_TX_SIG ?? null,
  payHandler = null,
  userPublicKey = null,
  amountLamports = 10_000_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  let token = sessionToken;
  if (!token && claimTxSig) {
    const claimed = await claimHolosolSession({
      chain: "solana",
      txSig: claimTxSig,
      fetchImpl,
    });
    token = claimed.token;
  }

  // Drop-in @solana/web3.js Connection replacement (replaces Helius / QuickNode):
  //   const connection = new Connection(connCfg.endpoint, connCfg.connectionConfig);
  const connCfg = createJupiterConnectionConfig({
    sessionToken: token,
    payHandler,
    fetchImpl,
  });

  const bot = createJupiterSwapBot({
    sessionToken: token,
    payHandler,
    fetchImpl,
  });

  const [quote, priorityFee] = await Promise.all([
    bot.getQuote({
      inputMint: SOL_MINT,
      outputMint: USDC_MINT,
      amount: amountLamports,
      slippageBps: 50,
    }),
    bot.estimatePriorityFee({
      writableAccounts: [SOL_MINT, USDC_MINT],
      percentile: 75,
    }),
  ]);

  let swapBuild = null;
  let simulation = null;
  if (userPublicKey) {
    swapBuild = await bot.buildSwapTransaction({
      quoteResponse: quote,
      userPublicKey,
      prioritizationFeeLamports: priorityFee.microLamports,
    });
    if (swapBuild?.swapTransaction) {
      simulation = await bot.simulateSwap(swapBuild.swapTransaction);
    }
  }

  return {
    rpcEndpoint: connCfg.endpoint,
    mode: bot.rpc.getState().mode,
    quote,
    priorityFee,
    swapBuild,
    simulation,
  };
}
