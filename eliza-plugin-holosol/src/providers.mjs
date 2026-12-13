import {
  FTL_LP_ZAP_PROGRAM_ID,
  HOLOSOL_CHAINS,
  HOLOSOL_MCP_ID,
  HOLOSOL_MCP_URL,
  HOLOSOL_TREASURY,
} from "./chains.mjs";
import { getOrCreateHolosolService } from "./service.mjs";

function makeProviderResult(text, values, data) {
  const result = { text, values, data };
  Object.defineProperty(result, "toString", {
    value: () => text,
    enumerable: false,
  });
  return result;
}

export function createHolosolRpcProvider(pluginOptions = {}) {
  return {
    name: "HOLOSOL_RPC_CONTEXT",
    description:
      "Provides 14-chain Holosol SuperRPC capabilities, active Zero-SDK /s/<token> session status, x402 v2 settlement mode, and /x402/claim treasury addresses.",
    dynamic: true,

    async get(runtime, _message, _state) {
      const service = getOrCreateHolosolService(runtime, pluginOptions);
      const summary = service.holosol.getSummary();
      const chainList = HOLOSOL_CHAINS.map((c) =>
        c.chainId ? `${c.slug}(${c.chainId})` : c.slug
      ).join(", ");

      const authMode = summary.hasSessionToken
        ? `Zero-SDK session active (${summary.sessionUrls.solana}, credits=${summary.lastCreditsRemaining ?? "unknown"})`
        : summary.hasPaymentSigner
          ? "x402 v2 auto-pay signer configured + 5-call free read trial"
          : `5-call free read trial (remaining=${summary.lastTrialRemaining ?? "unknown"}); x402 v2 or POST ${summary.baseUrl}/x402/claim available`;

      const text = [
        `[Holosol SuperRPC | ${summary.baseUrl} | MCP ${HOLOSOL_MCP_ID} @ ${HOLOSOL_MCP_URL}]`,
        `Chains (14): ${chainList}`,
        `Auth: ${authMode}`,
        `Uncapped: 10k getMultipleAccounts, 10k getSignatureStatuses, 10k getSignaturesForAddress, 5M getBlocks, 500k eth_getLogs, 500 JSON-RPC batch`,
        `Zero-SDK /x402/claim treasuries: Solana=${HOLOSOL_TREASURY.solana.owner} (SOL/USDC/USDT/USDG), EVM=${HOLOSOL_TREASURY.evm.treasury} (native/USDC/USDT/USDG/NOFLOWERS)`,
      ].join("\n");

      return makeProviderResult(
        text,
        {
          holosolBaseUrl: summary.baseUrl,
          holosolChainCount: summary.chainCount,
          holosolHasSession: summary.hasSessionToken,
          holosolCreditsRemaining: summary.lastCreditsRemaining,
          holosolTrialRemaining: summary.lastTrialRemaining,
          holosolSolanaSessionUrl: summary.sessionUrls?.solana ?? null,
        },
        {
          summary,
          chains: HOLOSOL_CHAINS,
          treasury: HOLOSOL_TREASURY,
        }
      );
    },
  };
}

export function createFtlLpFeedProvider(pluginOptions = {}) {
  const cacheMs = Number.isFinite(pluginOptions.ftlProviderCacheMs)
    ? pluginOptions.ftlProviderCacheMs
    : 15000;
  const feedLimit = Number.isFinite(pluginOptions.ftlProviderFeedLimit)
    ? pluginOptions.ftlProviderFeedLimit
    : 5;
  const hotLimit = Number.isFinite(pluginOptions.ftlProviderHotLimit)
    ? pluginOptions.ftlProviderHotLimit
    : 5;

  return {
    name: "HOLOSOL_FTL_LP_FEED",
    description:
      "Injects live FTL 37-DEX Solana LP firehose events, hot LP tokens, and mainnet lp-zap v4 Composer metadata into ElizaOS agent context.",
    dynamic: true,

    async get(runtime, _message, _state) {
      const service = getOrCreateHolosolService(runtime, pluginOptions);
      const now = Date.now();

      if (service.ftlCache.snapshot && now - service.ftlCache.ts < cacheMs) {
        return service.ftlCache.snapshot;
      }

      try {
        const [feedRes, hotRes, statusRes] = await Promise.all([
          service.ftl.getFeed({ limit: feedLimit }),
          service.ftl.getHotTokens({ limit: hotLimit }),
          service.ftl.getStatus(),
        ]);

        const events = feedRes.ok && Array.isArray(feedRes.data) ? feedRes.data : [];
        const hotTokens = hotRes.ok && Array.isArray(hotRes.data) ? hotRes.data : [];
        const lanes =
          statusRes.ok && Array.isArray(statusRes.data?.lanes) ? statusRes.data.lanes : [];
        const primaryLane = lanes.find((l) => l.connected) ?? null;

        const hotSummary = hotTokens
          .slice(0, hotLimit)
          .map(
            (t) =>
              `${t.symbol || t.address?.slice(0, 6)}(score=${t.score ?? "?"},lps=${t.lpWallets ?? "?"},ev=${t.events ?? "?"})`
          )
          .join(", ");

        const eventSummary = events
          .slice(0, feedLimit)
          .map(
            (e) =>
              `${e.venue}:${e.kind} ${e.tokenMeta?.symbol || e.token?.slice(0, 6)} ${e.quoteUi ?? "?"}`
          )
          .join(" | ");

        const text = [
          `[FTL 37-DEX Solana LP Feed | ${service.ftl.baseUrl} | lp-zap v4 ${FTL_LP_ZAP_PROGRAM_ID} (1 bp, 0 custody)]`,
          `Stream: ${primaryLane ? `connected slot=${primaryLane.lastSlot ?? "?"} programs=${primaryLane.filterPrograms ?? 37}` : "degraded"}`,
          `Hot LP tokens: ${hotSummary || "none"}`,
          `Latest LP events: ${eventSummary || "none"}`,
        ].join("\n");

        const result = makeProviderResult(
          text,
          {
            ftlBaseUrl: service.ftl.baseUrl,
            ftlConnected: Boolean(primaryLane),
            ftlLastSlot: primaryLane?.lastSlot ?? null,
            ftlHotCount: hotTokens.length,
            ftlFeedCount: events.length,
            ftlLpZapProgramId: FTL_LP_ZAP_PROGRAM_ID,
          },
          {
            status: statusRes.ok ? statusRes.data : null,
            hotTokens,
            events,
          }
        );

        service.ftlCache = { ts: now, snapshot: result };
        return result;
      } catch (err) {
        const text = `[FTL 37-DEX Solana LP Feed | ${service.ftl.baseUrl}] Temporarily unavailable (${err.message})`;
        return makeProviderResult(
          text,
          {
            ftlBaseUrl: service.ftl.baseUrl,
            ftlConnected: false,
            ftlError: err.message,
          },
          { error: err.message }
        );
      }
    },
  };
}
