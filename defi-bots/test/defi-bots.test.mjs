import test from "node:test";
import assert from "node:assert/strict";

import {
  FTL_LP_ZAP_PROGRAM_ID,
  JUPITER_V6_PROGRAM_ID,
  METEORA_DLMM_PROGRAM_ID,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  alignTickToSpacing,
  computePriorityFeePercentile,
  createFtlComposerClient,
  createJupiterSwapBot,
  createMeteoraDlmmKeeper,
  createOrcaRpcConfig,
  createOrcaWhirlpoolBot,
  evaluateDlmmRebalance,
  evaluateWhirlpoolPosition,
  isBlockhashFresh,
} from "../src/index.mjs";
import { runJupiterSwapRecipe } from "../recipes/jupiter-swap-bot.mjs";
import { runMeteoraKeeperRecipe } from "../recipes/meteora-dlmm-keeper.mjs";
import { runOrcaWhirlpoolRecipe } from "../recipes/orca-whirlpool-bot.mjs";
import { runFtlAtomicLpZapRecipe } from "../recipes/ftl-atomic-lp-zap.mjs";

const TEST_PAYER = "331nEBz4i3XjyaUHVyHnpw9xBoW7D6P1qMPnUPd76Mth";

function makeJsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

test("Jupiter swap bot adapter: quote, priority fee, simulate, and 10k confirmation batching", async () => {
  assert.equal(
    computePriorityFeePercentile(
      [{ prioritizationFee: 1000 }, { prioritizationFee: 5000 }, { prioritizationFee: 20000 }, { prioritizationFee: 50000 }],
      { percentile: 75 },
    ),
    20000,
  );

  const seenUrls = [];
  const mockFetch = async (url, init) => {
    seenUrls.push(url);
    if (url.includes("/quote?")) {
      return makeJsonResponse({
        inputMint: "So11111111111111111111111111111111111111112",
        outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        inAmount: "10000000",
        outAmount: "1500000",
      });
    }
    if (url.endsWith("/swap")) {
      return makeJsonResponse({
        swapTransaction: "AQAAAA_UNSIGNED_V0_SWAP_TX==",
        lastValidBlockHeight: 458909000,
      });
    }
    const rpcReq = JSON.parse(init.body);
    if (rpcReq.method === "getRecentPrioritizationFees") {
      return makeJsonResponse({
        jsonrpc: "2.0",
        id: rpcReq.id,
        result: [{ prioritizationFee: 2000 }, { prioritizationFee: 12000 }, { prioritizationFee: 40000 }],
      });
    }
    if (rpcReq.method === "simulateTransaction") {
      return makeJsonResponse({
        jsonrpc: "2.0",
        id: rpcReq.id,
        result: { value: { err: null, unitsConsumed: 84210, logs: ["Program JUP6... success"] } },
      });
    }
    if (rpcReq.method === "getSignatureStatuses") {
      const sigs = rpcReq.params[0];
      return makeJsonResponse({
        jsonrpc: "2.0",
        id: rpcReq.id,
        result: {
          value: sigs.map((_, i) => ({
            slot: 480900100 + i,
            err: null,
            confirmationStatus: i === 0 ? "finalized" : "confirmed",
          })),
        },
      });
    }
    throw new Error(`Unexpected mock call: ${url} ${init?.body}`);
  };

  const bot = createJupiterSwapBot({ sessionToken: "tok_jup_1", fetchImpl: mockFetch });
  assert.equal(bot.programId, JUPITER_V6_PROGRAM_ID);

  const recipeOut = await runJupiterSwapRecipe({
    sessionToken: "tok_jup_1",
    userPublicKey: TEST_PAYER,
    amountLamports: 10_000_000,
    fetchImpl: mockFetch,
  });
  assert.equal(recipeOut.rpcEndpoint, "https://holosol.xyz/s/tok_jup_1");
  assert.equal(recipeOut.mode, "zero-sdk-session");
  assert.equal(recipeOut.priorityFee.microLamports, 12000);
  assert.equal(recipeOut.simulation.ok, true);
  assert.equal(recipeOut.simulation.unitsConsumed, 84210);

  // Batch check 300 signatures in ONE Holosol RPC call (exceeds legacy 256 cap!)
  const sigs = Array.from({ length: 300 }, (_, i) => `sig_${i}`);
  const statuses = await bot.batchCheckConfirmations(sigs);
  assert.equal(statuses.length, 300);
  assert.equal(statuses[0].confirmed, true);
  assert.equal(statuses[299].confirmed, true);
});

test("Meteora DLMM keeper: rebalance math, 10k gMA batching, FTL feed, and atomic lp-zap compose", async () => {
  const inRange = evaluateDlmmRebalance({ activeBinId: 100, lowerBinId: 90, upperBinId: 110, triggerBufferBins: 2 });
  assert.equal(inRange.status, "in-range");
  assert.equal(inRange.shouldRebalance, false);

  const nearEdge = evaluateDlmmRebalance({ activeBinId: 109, lowerBinId: 90, upperBinId: 110, triggerBufferBins: 2 });
  assert.equal(nearEdge.status, "near-edge");
  assert.equal(nearEdge.shouldRebalance, true);

  const outAbove = evaluateDlmmRebalance({ activeBinId: 120, lowerBinId: 90, upperBinId: 110 });
  assert.equal(outAbove.status, "out-of-range");
  assert.equal(outAbove.direction, "above");
  assert.equal(outAbove.recommendedLowerBinId, 110);
  assert.equal(outAbove.recommendedUpperBinId, 130);

  const mockFetch = async (url, init) => {
    if (url.startsWith("https://holosol.xyz/s/tok_met")) {
      const rpcReq = JSON.parse(init.body);
      assert.equal(rpcReq.method, "getMultipleAccounts");
      const keys = rpcReq.params[0];
      return makeJsonResponse({
        jsonrpc: "2.0",
        id: rpcReq.id,
        result: {
          value: keys.map(() => ({ lamports: 2039280, owner: METEORA_DLMM_PROGRAM_ID, data: ["AAAA", "base64"] })),
        },
      });
    }
    if (url.includes("/api/feed?")) {
      assert.ok(url.includes("venue=meteora-dlmm"));
      return makeJsonResponse([{ venue: "meteora-dlmm", kind: "add", slot: 480900500 }]);
    }
    if (url.endsWith("/api/composer/tx/batch")) {
      const body = JSON.parse(init.body);
      assert.equal(body.payer, TEST_PAYER);
      return makeJsonResponse({
        transaction: "AQAAAA_METEORA_LP_ZAP_TX==",
        composed: true,
        composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
        composerFeeBps: 1,
        expiresAtMs: Date.now() + 60_000,
        simulation: { ok: true, err: null, unitsConsumed: 21554 },
      });
    }
    throw new Error(`Unexpected mock URL: ${url}`);
  };

  const keeper = createMeteoraDlmmKeeper({ sessionToken: "tok_met", fetchImpl: mockFetch });
  const feed = await keeper.watchMeteoraFeed({ limit: 5 });
  assert.equal(feed[0].venue, "meteora-dlmm");

  // Fetch 250 pool/binArray accounts in 1 call (>100 Helius/QuickNode cap)
  const keys = Array.from({ length: 250 }, (_, i) => `BinArrayKey${i}`);
  const out = await runMeteoraKeeperRecipe({
    sessionToken: "tok_met",
    poolAndBinArrayPubkeys: keys,
    activeBinId: 120,
    lowerBinId: 90,
    upperBinId: 110,
    payer: TEST_PAYER,
    rebalanceInstructions: [{ programId: "native", instruction: "syncNative", args: {}, accounts: {} }],
    fetchImpl: mockFetch,
  });
  assert.equal(out.fetchedAccountCount, 250);
  assert.equal(out.signal.shouldRebalance, true);
  assert.equal(out.composedTx.composed, true);
  assert.equal(out.composedTx.composerProgramId, FTL_LP_ZAP_PROGRAM_ID);
});

test("Orca Whirlpool LP bot: web3+kit configs, tick-spacing alignment, 10k gMA, and atomic lp-zap", async () => {
  assert.equal(alignTickToSpacing(130, 64), 128);
  assert.equal(alignTickToSpacing(-5, 64), -64);

  const evalOut = evaluateWhirlpoolPosition({
    currentTickIndex: 1300,
    tickLowerIndex: 0,
    tickUpperIndex: 1280,
    tickSpacing: 64,
  });
  assert.equal(evalOut.status, "out-of-range");
  assert.equal(evalOut.shouldRebalance, true);
  assert.equal(evalOut.recommendedTickLower % 64, 0);
  assert.equal(evalOut.recommendedTickUpper % 64, 0);

  const cfg = createOrcaRpcConfig({ sessionToken: "tok_orca" });
  assert.equal(cfg.web3.endpoint, "https://holosol.xyz/s/tok_orca");
  assert.equal(cfg.kit.rpcUrl, "https://holosol.xyz/s/tok_orca");

  const mockFetch = async (url, init) => {
    if (url.startsWith("https://holosol.xyz/s/tok_orca")) {
      const rpcReq = JSON.parse(init.body);
      const keys = rpcReq.params[0];
      return makeJsonResponse({
        jsonrpc: "2.0",
        id: rpcReq.id,
        result: {
          value: keys.map(() => ({ lamports: 1500000, owner: ORCA_WHIRLPOOL_PROGRAM_ID, data: ["BBBB", "base64"] })),
        },
      });
    }
    if (url.includes("/api/feed?")) {
      assert.ok(url.includes("venue=orca"));
      return makeJsonResponse([{ venue: "orca", kind: "swap", slot: 480900510 }]);
    }
    if (url.endsWith("/api/composer/tx/batch")) {
      return makeJsonResponse({
        transaction: "AQAAAA_ORCA_LP_ZAP_TX==",
        composed: true,
        composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
        composerFeeBps: 1,
        expiresAtMs: Date.now() + 60_000,
        simulation: { ok: true, err: null, unitsConsumed: 22100 },
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const bot = createOrcaWhirlpoolBot({ sessionToken: "tok_orca", fetchImpl: mockFetch });
  const feed = await bot.watchOrcaFeed({ limit: 5 });
  assert.equal(feed[0].venue, "orca");

  const recipeOut = await runOrcaWhirlpoolRecipe({
    sessionToken: "tok_orca",
    whirlpoolAndTickArrayPubkeys: Array.from({ length: 150 }, (_, i) => `TickArr${i}`),
    currentTickIndex: 1300,
    tickLowerIndex: 0,
    tickUpperIndex: 1280,
    tickSpacing: 64,
    payer: TEST_PAYER,
    rebalanceInstructions: [{ programId: "native", instruction: "syncNative", args: {}, accounts: {} }],
    fetchImpl: mockFetch,
  });
  assert.equal(recipeOut.fetchedAccountCount, 150);
  assert.equal(recipeOut.evaluation.shouldRebalance, true);
  assert.equal(recipeOut.composedTx.simulation.ok, true);
});

test("FTL /api/composer adapter: health, yolo, batch, self-compose guard, and blockhash freshness", async () => {
  const now = 1_700_000_000_000;
  assert.equal(isBlockhashFresh({ expiresAtMs: now + 30_000 }, now), true);
  assert.equal(isBlockhashFresh({ expiresAtMs: now + 2_000 }, now, 5_000), false);

  const mockFetch = async (url, init) => {
    if (url.endsWith("/api/composer/health")) {
      return makeJsonResponse({
        ok: true,
        version: "4.1.0",
        programId: FTL_LP_ZAP_PROGRAM_ID,
        feeBps: 1,
        indexedPrograms: 37,
      });
    }
    if (url.endsWith("/api/venues/solana")) {
      return makeJsonResponse({ count: 37, venues: [{ venue: "orca", program: ORCA_WHIRLPOOL_PROGRAM_ID }] });
    }
    if (url.endsWith("/api/composer/yolo")) {
      const body = JSON.parse(init.body);
      assert.equal(body.payer, TEST_PAYER);
      return makeJsonResponse({
        verdict: "simulated",
        composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
        composerFeeBps: 1,
        expiresAtMs: Date.now() + 60_000,
        simulation: { ok: true, err: null, unitsConsumed: 19917 },
        closest: { transaction: "AQAAAA_YOLO_TX==" },
      });
    }
    if (url.endsWith("/api/composer/tx/batch")) {
      return makeJsonResponse({
        transaction: "AQAAAA_BATCH_TX==",
        composed: true,
        composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
        composerFeeBps: 1,
        expiresAtMs: Date.now() + 60_000,
        simulation: { ok: true, err: null, unitsConsumed: 21554 },
      });
    }
    throw new Error(`Unexpected FTL mock URL: ${url}`);
  };

  const ftl = createFtlComposerClient({ fetchImpl: mockFetch });
  const venues = await ftl.venues();
  assert.equal(venues.count, 37);

  // Client-side guard blocks self-composition of ETZVHjJs...
  assert.throws(
    () =>
      ftl.composeBatch({
        payer: TEST_PAYER,
        instructions: [{ programId: FTL_LP_ZAP_PROGRAM_ID, instruction: "noop", args: {}, accounts: {} }],
      }),
    /Self-composition of lp-zap program/,
  );

  // Invalid payer rejected cleanly
  assert.throws(() => ftl.yolo({ intent: "wrap 0.01 SOL", payer: "not-a-pubkey!" }), /base58/);

  const recipeOut = await runFtlAtomicLpZapRecipe({
    payer: TEST_PAYER,
    intent: "wrap 0.01 SOL to wSOL",
    fetchImpl: mockFetch,
  });
  assert.equal(recipeOut.composerProgramId, FTL_LP_ZAP_PROGRAM_ID);
  assert.equal(recipeOut.indexedPrograms, 37);
  assert.equal(recipeOut.simOk, true);
  assert.equal(recipeOut.blockhashFresh, true);
  assert.equal(recipeOut.unsignedTransactionBase64, "AQAAAA_YOLO_TX==");
});

test("live read-only smoke test against ftl.holosol.xyz (enabled when HOLOSOL_LIVE_SMOKE=1)", {
  skip: process.env.HOLOSOL_LIVE_SMOKE !== "1",
}, async () => {
  const ftl = createFtlComposerClient();
  const health = await ftl.health();
  assert.equal(health.ok, true);
  assert.equal(health.programId, FTL_LP_ZAP_PROGRAM_ID);
  assert.equal(health.indexedPrograms, 37);

  const yoloOut = await runFtlAtomicLpZapRecipe({
    payer: TEST_PAYER,
    intent: "wrap 0.01 SOL to wSOL",
  });
  assert.equal(yoloOut.simOk, true);
  assert.equal(yoloOut.blockhashFresh, true);
  assert.ok(yoloOut.unsignedTransactionBase64 && yoloOut.unsignedTransactionBase64.length > 50);

  const batchOut = await ftl.composeBatch({
    payer: TEST_PAYER,
    instructions: [
      {
        programId: "native",
        instruction: "createAtaIdempotent",
        args: { mint: "So11111111111111111111111111111111111111112" },
        accounts: {},
      },
      {
        programId: "native",
        instruction: "transfer",
        args: { to: "DrfWXM7aEjsYNBCYHWRv57aor2etiuum97HedhcPmPdu", lamports: "10000000" },
        accounts: {},
      },
      {
        programId: "native",
        instruction: "syncNative",
        args: {},
        accounts: {},
      },
    ],
    compose: {},
  });
  assert.equal(batchOut.composed, true);
  assert.equal(batchOut.simulation?.ok, true);
});
