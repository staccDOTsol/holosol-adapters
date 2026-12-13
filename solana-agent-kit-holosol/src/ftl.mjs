/**
 * FTL v4.1.0 Atomic Composer (`lp-zap` ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ, 1 bp, 37 Solana DEXs)
 * methods for `sendaifun/solana-agent-kit`.
 *
 * Safe-by-default: compilation and mainnet simulation are returned without broadcasting
 * unless `execute: true` is explicitly requested AND simulation passed (`simulation.ok === true`).
 */

import {
  FTL_BASE_URL,
  FTL_LP_ZAP_FEE_BPS,
  FTL_LP_ZAP_PROGRAM_ID,
  isValidBase58Pubkey,
} from "./constants.mjs";
import { normalizeBaseUrl, redactSecrets } from "./x402.mjs";

function resolvePayer(ctx, explicitPayer) {
  const candidate =
    explicitPayer ??
    ctx.agent?.wallet?.publicKey?.toBase58?.() ??
    (typeof ctx.agent?.wallet?.publicKey === "string" ? ctx.agent.wallet.publicKey : null);
  const payer = String(candidate ?? "").trim();
  if (!isValidBase58Pubkey(payer)) {
    throw new Error(
      "A valid base58 Solana payer public key is required (pass `payer` or initialize plugin on a SolanaAgentKit with a wallet)"
    );
  }
  return payer;
}

async function ftlRequest(ctx, path, { method = "GET", body = undefined } = {}) {
  const url = `${normalizeBaseUrl(ctx.ftlBaseUrl || FTL_BASE_URL)}${path}`;
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";

  const resp = await ctx.rawFetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!resp.ok) {
    const errMsg = json?.error?.message ?? json?.error ?? json?.message ?? `HTTP ${resp.status}`;
    const err = new Error(`FTL ${method} ${path} failed (${resp.status}): ${redactSecrets(errMsg)}`);
    err.status = resp.status;
    err.response = json;
    throw err;
  }

  return json;
}

/**
 * Picks the highest-ranked simulated executable plan from an FTL Composer response.
 */
export function selectBestComposerPlan(response) {
  if (!response) return null;
  if (typeof response.transaction === "string" && response.transaction.length > 0) {
    return response;
  }
  const plans = Array.isArray(response.plans) ? response.plans : [];
  const simOk = plans.find((p) => p?.simulation?.ok === true && typeof p.transaction === "string");
  if (simOk) return simOk;
  return plans.find((p) => typeof p?.transaction === "string") ?? plans[0] ?? null;
}

/**
 * Optional execution helper: deserializes a base64 VersionedTransaction (via `ctx.deserializeTransaction`
 * or dynamically imported `@solana/web3.js`), signs via `agent.wallet`, and respects `signOnly`.
 */
async function maybeExecutePlan(ctx, plan, { execute = false, signOnly = undefined } = {}) {
  if (!execute) return null;
  if (!plan || typeof plan.transaction !== "string") {
    throw new Error("Cannot execute FTL lp-zap plan: no serialized transaction returned");
  }
  if (plan.simulation && plan.simulation.ok === false) {
    throw new Error(
      `Refusing to execute FTL lp-zap transaction because mainnet simulation failed: ${JSON.stringify(plan.simulation.err)}`
    );
  }
  const wallet = ctx.agent?.wallet;
  if (!wallet) {
    throw new Error("Cannot execute FTL lp-zap transaction: SolanaAgentKit wallet is not initialized");
  }

  const rawBytes = Buffer.from(plan.transaction, "base64");
  let txObj;
  if (typeof ctx.deserializeTransaction === "function") {
    txObj = ctx.deserializeTransaction(rawBytes);
  } else {
    try {
      const web3 = await import("@solana/web3.js");
      txObj = web3.VersionedTransaction.deserialize(rawBytes);
    } catch {
      throw new Error(
        "To execute FTL lp-zap transactions, install `@solana/web3.js` or provide `deserializeTransaction` in plugin options"
      );
    }
  }

  const shouldSignOnly = Boolean(signOnly ?? ctx.agent?.config?.signOnly);
  if (shouldSignOnly) {
    if (typeof wallet.signTransaction !== "function") {
      throw new Error("Wallet does not implement signTransaction()");
    }
    const signed = await wallet.signTransaction(txObj);
    const serialized =
      typeof signed?.serialize === "function"
        ? Buffer.from(signed.serialize()).toString("base64")
        : null;
    return {
      mode: "signOnly",
      signedTransactionBase64: serialized,
    };
  }

  if (typeof wallet.signAndSendTransaction === "function") {
    const out = await wallet.signAndSendTransaction(txObj);
    return {
      mode: "broadcast",
      signature: typeof out === "string" ? out : out?.signature ?? null,
    };
  }
  if (typeof wallet.sendTransaction === "function") {
    const sig = await wallet.sendTransaction(txObj, ctx.agent?.connection);
    return {
      mode: "broadcast",
      signature: typeof sig === "string" ? sig : sig?.signature ?? null,
    };
  }
  throw new Error("Wallet implements neither signAndSendTransaction() nor sendTransaction()");
}

/**
 * Fetches FTL v4.1.0 Composer health, lp-zap program ID (`ETZVHjJs...`), feeBps (1),
 * and the 37 indexed Solana DEX programs.
 */
export async function getFtlComposerInfo(ctx) {
  return ftlRequest(ctx, "/api/composer/health");
}

/**
 * Compiles & mainnet-simulates ranked atomic `lp-zap` v4 (`ETZVHjJs...`) plans
 * from a natural-language DeFi/LP intent via `POST /api/composer/intent`.
 */
export async function ftlComposerIntent(
  ctx,
  { intent, payer, execute = false, signOnly = undefined } = {}
) {
  const cleanIntent = String(intent ?? "").trim();
  if (!cleanIntent) {
    throw new Error("intent is required for FTL /api/composer/intent");
  }
  const resolvedPayer = resolvePayer(ctx, payer);
  const response = await ftlRequest(ctx, "/api/composer/intent", {
    method: "POST",
    body: {
      intent: cleanIntent,
      payer: resolvedPayer,
    },
  });

  const bestPlan = selectBestComposerPlan(response);
  const execution = await maybeExecutePlan(ctx, bestPlan, { execute, signOnly });

  return {
    ...response,
    composerProgramId: response?.composerProgramId ?? FTL_LP_ZAP_PROGRAM_ID,
    composerFeeBps: response?.composerFeeBps ?? FTL_LP_ZAP_FEE_BPS,
    bestPlan,
    ...(execution ? { execution } : {}),
  };
}

/**
 * Single-shot greedy atomic `lp-zap` route compilation + mainnet simulation
 * via `POST /api/composer/yolo`.
 */
export async function ftlComposerYolo(
  ctx,
  { intent, payer, execute = false, signOnly = undefined } = {}
) {
  const cleanIntent = String(intent ?? "").trim();
  if (!cleanIntent) {
    throw new Error("intent is required for FTL /api/composer/yolo");
  }
  const resolvedPayer = resolvePayer(ctx, payer);
  const response = await ftlRequest(ctx, "/api/composer/yolo", {
    method: "POST",
    body: {
      intent: cleanIntent,
      payer: resolvedPayer,
    },
  });

  const bestPlan = selectBestComposerPlan(response);
  const execution = await maybeExecutePlan(ctx, bestPlan, { execute, signOnly });

  return {
    ...response,
    composerProgramId: response?.composerProgramId ?? FTL_LP_ZAP_PROGRAM_ID,
    composerFeeBps: response?.composerFeeBps ?? FTL_LP_ZAP_FEE_BPS,
    bestPlan,
    ...(execution ? { execution } : {}),
  };
}

/**
 * Atomically composes custom multi-DEX instructions inside FTL `lp-zap` v4 (`ETZVHjJs...`)
 * via `POST /api/composer/tx/batch`.
 *
 * Enforces a client-side safety guard rejecting self-composition of `ETZVHjJs...`.
 */
export async function ftlComposerBatch(
  ctx,
  {
    payer,
    instructions,
    minOutChecks = undefined,
    computeUnits = undefined,
    priorityFeeMicroLamports = undefined,
    execute = false,
    signOnly = undefined,
  } = {}
) {
  const resolvedPayer = resolvePayer(ctx, payer);
  if (!Array.isArray(instructions) || instructions.length === 0) {
    throw new Error("instructions must be a non-empty array for FTL /api/composer/tx/batch");
  }
  if (instructions.length > 32) {
    throw new Error("instructions array exceeds max batch size (32)");
  }

  for (let i = 0; i < instructions.length; i++) {
    const ix = instructions[i];
    if (!ix || typeof ix !== "object") {
      throw new Error(`Invalid instruction at index ${i}`);
    }
    if (String(ix.programId ?? "").trim() === FTL_LP_ZAP_PROGRAM_ID) {
      throw new Error(
        `Self-composition of lp-zap program (${FTL_LP_ZAP_PROGRAM_ID}) is disallowed at instructions[${i}]`
      );
    }
  }

  const body = {
    payer: resolvedPayer,
    instructions,
    ...(minOutChecks ? { minOutChecks } : {}),
    ...(computeUnits !== undefined ? { computeUnits } : {}),
    ...(priorityFeeMicroLamports !== undefined ? { priorityFeeMicroLamports } : {}),
  };

  const response = await ftlRequest(ctx, "/api/composer/tx/batch", {
    method: "POST",
    body,
  });

  const bestPlan = selectBestComposerPlan(response);
  const execution = await maybeExecutePlan(ctx, bestPlan, { execute, signOnly });

  return {
    ...response,
    composerProgramId: response?.composerProgramId ?? FTL_LP_ZAP_PROGRAM_ID,
    composerFeeBps: response?.composerFeeBps ?? FTL_LP_ZAP_FEE_BPS,
    ...(execution ? { execution } : {}),
  };
}

/**
 * Introspects any Solana program's IDL, discriminators, and accounts
 * via FTL Greedy Research (`POST /api/composer/learn/:programId`).
 */
export async function ftlComposerLearn(ctx, programId) {
  const cleanId = String(programId ?? "").trim();
  if (!isValidBase58Pubkey(cleanId)) {
    throw new Error("programId must be a valid base58 Solana public key");
  }
  return ftlRequest(ctx, `/api/composer/learn/${encodeURIComponent(cleanId)}`, {
    method: "POST",
  });
}

/**
 * Lists all 37 indexed Solana LP DEX venues on FTL (`GET /api/venues/solana`).
 */
export async function ftlListVenues(ctx) {
  return ftlRequest(ctx, "/api/venues/solana");
}

/**
 * Fetches live FTL LP & swap feed (`GET /api/feed`).
 */
export async function ftlGetFeed(ctx, { venue = undefined, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (venue) params.set("venue", String(venue));
  if (limit !== undefined) params.set("limit", String(limit));
  const qs = params.toString();
  return ftlRequest(ctx, `/api/feed${qs ? `?${qs}` : ""}`);
}
