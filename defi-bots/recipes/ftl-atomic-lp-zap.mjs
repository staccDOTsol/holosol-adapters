/**
 * Recipe: Atomic Mainnet lp-zap v4 Composition via FTL /api/composer (ETZVHjJs...).
 *
 * Builds and mainnet-simulates unsigned v0 transactions (1 bp on fee-enabled hops, 0 custody).
 * Bots inspect `simulation.ok` and `isBlockhashFresh()` before signing locally.
 */

import {
  FTL_LP_ZAP_PROGRAM_ID,
  createFtlComposerClient,
  isBlockhashFresh,
} from "../src/index.mjs";

export async function runFtlAtomicLpZapRecipe({
  payer,
  intent = "wrap 0.01 SOL to wSOL",
  instructions = null,
  baseUrl = undefined,
  fetchImpl = globalThis.fetch,
} = {}) {
  const ftl = createFtlComposerClient({
    ...(baseUrl ? { baseUrl } : {}),
    fetchImpl,
  });

  const health = await ftl.health();
  if (health?.programId !== FTL_LP_ZAP_PROGRAM_ID) {
    throw new Error(`Unexpected FTL lp-zap programId: ${health?.programId}`);
  }

  const built =
    Array.isArray(instructions) && instructions.length > 0
      ? await ftl.composeBatch({ payer, instructions, compose: {} })
      : await ftl.yolo({ intent, payer });

  return {
    composerProgramId: built.composerProgramId ?? health.programId,
    feeBps: built.composerFeeBps ?? health.feeBps,
    indexedPrograms: health.indexedPrograms,
    simOk: Boolean(built.simulation?.ok),
    unitsConsumed: built.simulation?.unitsConsumed ?? 0,
    blockhashFresh: isBlockhashFresh(built),
    unsignedTransactionBase64: built.transaction ?? built.closest?.transaction ?? null,
    raw: built,
  };
}
