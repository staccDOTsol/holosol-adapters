/**
 * Drop-in plugin for `sendaifun/solana-agent-kit` exposing:
 *  - Holosol SuperRPC (14 chains: Solana + 13 EVM incl. Robinhood 4663, 10k getMultipleAccounts, 500k eth_getLogs)
 *  - Both x402 v2 auto-payment AND Zero-SDK `POST /x402/claim` -> `/s/<token>` plain URLs
 *  - FTL v4.1.0 `/api/composer` atomic `lp-zap` (`ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`, 1 bp, 37 Solana DEXs)
 *
 * Usage:
 *   import { SolanaAgentKit } from "solana-agent-kit";
 *   import HolosolPlugin, { createHolosolPlugin } from "solana-agent-kit-holosol";
 *
 *   const agent = new SolanaAgentKit(wallet, "https://holosol.xyz/rpc", config)
 *     .use(createHolosolPlugin({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN }));
 */

import { createHolosolActions } from "./actions.mjs";
import {
  FTL_BASE_URL,
  FTL_INDEXED_DEX_COUNT,
  FTL_LP_ZAP_FEE_BPS,
  FTL_LP_ZAP_FEE_RECIPIENT,
  FTL_LP_ZAP_PROGRAM_ID,
  HEADER_HOLOSOL_SESSION,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HOLOSOL_BASE_URL,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_CHAINS,
  HOLOSOL_CLAIM_PATH,
  HOLOSOL_EVM_CHAIN_SLUGS,
  HOLOSOL_FACILITATORS,
  HOLOSOL_MAX_ETH_GET_LOGS_SPAN,
  HOLOSOL_MAX_GET_BLOCKS_SPAN,
  HOLOSOL_MAX_GMA_KEYS,
  HOLOSOL_MAX_GSFA_LIMIT,
  HOLOSOL_MAX_JSONRPC_BATCH,
  HOLOSOL_MCP_URL,
  HOLOSOL_PRICING_PATH,
  HOLOSOL_SOLANA_RPC_URL,
  HOLOSOL_TREASURIES,
  HOLOSOL_WELL_KNOWN_X402_PATH,
  SOLANA_ACCEPTED_MINTS,
  SOLANA_MAINNET_CAIP2,
  X402_VERSION,
  isValidBase58Pubkey,
  isValidEvmTxHash,
  isValidSolanaSignature,
  resolveHolosolChain,
} from "./constants.mjs";
import {
  ftlComposerBatch,
  ftlComposerIntent,
  ftlComposerLearn,
  ftlComposerYolo,
  ftlGetFeed,
  ftlListVenues,
  getFtlComposerInfo,
  selectBestComposerPlan,
} from "./ftl.mjs";
import {
  claimHolosolSession,
  getMultipleAccounts10k,
  holosolGetDiscovery,
  holosolGetLogs500k,
  holosolGetPricing,
  holosolRpcCall,
} from "./holosol.mjs";
import { ValidationError, getSchemaBuilder, isNativeZodLoaded, liteZ } from "./schema.mjs";
import {
  buildAllSessionUrls,
  buildX402PaymentEnvelope,
  createHolosolFetch,
  decodeBase64Json,
  detectFacilitatorId,
  encodeBase64Json,
  extractHolosolTelemetry,
  getHolosolRpcUrl,
  getHolosolSessionUrl,
  parsePaymentRequired,
  redactSecrets,
  selectPaymentRail,
  summarizeQuote,
} from "./x402.mjs";

export {
  FTL_BASE_URL,
  FTL_INDEXED_DEX_COUNT,
  FTL_LP_ZAP_FEE_BPS,
  FTL_LP_ZAP_FEE_RECIPIENT,
  FTL_LP_ZAP_PROGRAM_ID,
  HEADER_HOLOSOL_SESSION,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HOLOSOL_BASE_URL,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_CHAINS,
  HOLOSOL_CLAIM_PATH,
  HOLOSOL_EVM_CHAIN_SLUGS,
  HOLOSOL_FACILITATORS,
  HOLOSOL_MAX_ETH_GET_LOGS_SPAN,
  HOLOSOL_MAX_GET_BLOCKS_SPAN,
  HOLOSOL_MAX_GMA_KEYS,
  HOLOSOL_MAX_GSFA_LIMIT,
  HOLOSOL_MAX_JSONRPC_BATCH,
  HOLOSOL_MCP_URL,
  HOLOSOL_PRICING_PATH,
  HOLOSOL_SOLANA_RPC_URL,
  HOLOSOL_TREASURIES,
  HOLOSOL_WELL_KNOWN_X402_PATH,
  SOLANA_ACCEPTED_MINTS,
  SOLANA_MAINNET_CAIP2,
  ValidationError,
  X402_VERSION,
  buildAllSessionUrls,
  buildX402PaymentEnvelope,
  claimHolosolSession,
  createHolosolActions,
  createHolosolFetch,
  decodeBase64Json,
  detectFacilitatorId,
  encodeBase64Json,
  extractHolosolTelemetry,
  ftlComposerBatch,
  ftlComposerIntent,
  ftlComposerLearn,
  ftlComposerYolo,
  ftlGetFeed,
  ftlListVenues,
  getFtlComposerInfo,
  getHolosolRpcUrl,
  getHolosolSessionUrl,
  getMultipleAccounts10k,
  getSchemaBuilder,
  holosolGetDiscovery,
  holosolGetLogs500k,
  holosolGetPricing,
  holosolRpcCall,
  isNativeZodLoaded,
  isValidBase58Pubkey,
  isValidEvmTxHash,
  isValidSolanaSignature,
  liteZ,
  parsePaymentRequired,
  redactSecrets,
  resolveHolosolChain,
  selectBestComposerPlan,
  selectPaymentRail,
  summarizeQuote,
};

function isAgentLike(obj) {
  return Boolean(obj && typeof obj === "object" && ("wallet" in obj || "connection" in obj || "actions" in obj));
}

/**
 * Helper to create `@solana/web3.js` `Connection` options pre-wired with Holosol x402 v2 fetch
 * or a Zero-SDK `/s/<token>` session URL.
 */
export function createHolosolConnectionConfig(options = {}) {
  const endpoint = options.sessionToken
    ? getHolosolSessionUrl("solana", options.sessionToken, options.holosolBaseUrl)
    : getHolosolRpcUrl("solana", options.holosolBaseUrl);
  const fetchFn = createHolosolFetch(options);
  return {
    endpoint,
    config: {
      commitment: options.commitment ?? "confirmed",
      fetch: fetchFn,
    },
  };
}

/**
 * Factory creating a configured `sendaifun/solana-agent-kit` v2 `Plugin`.
 */
export function createHolosolPlugin(options = {}) {
  const rawFetch = options.baseFetch ?? globalThis.fetch.bind(globalThis);
  const x402Fetch = createHolosolFetch({
    baseFetch: rawFetch,
    sessionToken: options.sessionToken ?? null,
    payHandler: options.payHandler ?? null,
    facilitator: options.facilitator ?? "auto",
    asset: options.asset ?? "usdc",
    network: options.network ?? SOLANA_MAINNET_CAIP2,
    maxPaymentUsd: options.maxPaymentUsd ?? 0.05,
    simulateOnly: options.simulateOnly ?? false,
    onQuote: options.onQuote,
    onPaymentResponse: options.onPaymentResponse,
  });

  const ctx = {
    agent: null,
    holosolBaseUrl: options.holosolBaseUrl ?? HOLOSOL_BASE_URL,
    ftlBaseUrl: options.ftlBaseUrl ?? FTL_BASE_URL,
    rawFetch,
    fetch: x402Fetch,
    deserializeTransaction: options.deserializeTransaction ?? null,
    getSessionToken: () => x402Fetch.getSessionToken(),
    setSessionToken: (token) => x402Fetch.setSessionToken(token),
  };

  const resolveCallCtx = (maybeAgent, rest) => {
    if (isAgentLike(maybeAgent)) {
      return { callCtx: { ...ctx, agent: maybeAgent }, args: rest };
    }
    return { callCtx: ctx, args: [maybeAgent, ...rest] };
  };

  const methods = {
    holosolGetMultipleAccounts: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return getMultipleAccounts10k(callCtx, args[0], args[1]);
    },
    holosolClaimSession: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return claimHolosolSession(callCtx, args[0]);
    },
    holosolRpcCall: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return holosolRpcCall(callCtx, args[0]);
    },
    holosolGetLogs500k: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return holosolGetLogs500k(callCtx, args[0]);
    },
    holosolGetPricing: async function (arg1, ...rest) {
      const { callCtx } = resolveCallCtx(arg1, rest);
      return holosolGetPricing(callCtx);
    },
    holosolGetDiscovery: async function (arg1, ...rest) {
      const { callCtx } = resolveCallCtx(arg1, rest);
      return holosolGetDiscovery(callCtx);
    },
    holosolGetSessionUrl: function (chain = "solana", token = undefined) {
      const tok = token ?? ctx.getSessionToken();
      return getHolosolSessionUrl(chain, tok, ctx.holosolBaseUrl);
    },
    holosolGetAllSessionUrls: function (token = undefined) {
      const tok = token ?? ctx.getSessionToken();
      return buildAllSessionUrls(tok, ctx.holosolBaseUrl);
    },
    holosolSetSessionToken: function (token) {
      ctx.setSessionToken(token);
      return token ? buildAllSessionUrls(token, ctx.holosolBaseUrl) : null;
    },
    ftlComposerInfo: async function (arg1, ...rest) {
      const { callCtx } = resolveCallCtx(arg1, rest);
      return getFtlComposerInfo(callCtx);
    },
    ftlComposerIntent: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return ftlComposerIntent(callCtx, args[0]);
    },
    ftlComposerYolo: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return ftlComposerYolo(callCtx, args[0]);
    },
    ftlComposerBatch: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return ftlComposerBatch(callCtx, args[0]);
    },
    ftlComposerLearn: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return ftlComposerLearn(callCtx, args[0]);
    },
    ftlListVenues: async function (arg1, ...rest) {
      const { callCtx } = resolveCallCtx(arg1, rest);
      return ftlListVenues(callCtx);
    },
    ftlGetFeed: async function (arg1, ...rest) {
      const { callCtx, args } = resolveCallCtx(arg1, rest);
      return ftlGetFeed(callCtx, args[0]);
    },
  };

  const actions = createHolosolActions(ctx, options.zod ?? null);

  const plugin = {
    name: options.name ?? "holosol",
    methods,
    actions,
    initialize(agent) {
      ctx.agent = agent ?? null;
      const cfg = agent?.config ?? {};
      const otherKeys = cfg.OTHER_API_KEYS ?? {};
      if (!ctx.getSessionToken()) {
        const cfgTok = cfg.HOLOSOL_SESSION_TOKEN ?? otherKeys.HOLOSOL_SESSION_TOKEN ?? null;
        if (cfgTok) ctx.setSessionToken(cfgTok);
      }
      if (!options.holosolBaseUrl) {
        const cfgUrl = cfg.HOLOSOL_BASE_URL ?? otherKeys.HOLOSOL_BASE_URL ?? null;
        if (cfgUrl) ctx.holosolBaseUrl = cfgUrl;
      }
      if (!options.ftlBaseUrl) {
        const cfgFtl = cfg.FTL_BASE_URL ?? otherKeys.FTL_BASE_URL ?? null;
        if (cfgFtl) ctx.ftlBaseUrl = cfgFtl;
      }
    },
  };

  return plugin;
}

/**
 * Default zero-config `sendaifun/solana-agent-kit` plugin instance:
 *   agent.use(HolosolPlugin)
 */
const HolosolPlugin = createHolosolPlugin();

export default HolosolPlugin;
