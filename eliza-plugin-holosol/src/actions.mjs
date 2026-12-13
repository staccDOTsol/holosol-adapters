import {
  FTL_LP_ZAP_PROGRAM_ID,
  HOLOSOL_CHAINS,
  HOLOSOL_TREASURY,
  resolveChain,
} from "./chains.mjs";
import { getOrCreateHolosolService } from "./service.mjs";

const EVM_TX_RE = /\b(0x[0-9a-fA-F]{64})\b/;
const SOL_SIG_RE = /\b([1-9A-HJ-NP-Za-km-z]{80,96})\b/;
const KNOWN_SOLANA_METHODS = [
  "getSlot",
  "getVersion",
  "getHealth",
  "getBlockHeight",
  "getLatestBlockhash",
  "getBalance",
  "getAccountInfo",
  "getMultipleAccounts",
  "getSignatureStatuses",
  "getSignaturesForAddress",
  "getBlocks",
  "getTransaction",
  "getTokenAccountsByOwner",
  "getProgramAccounts",
  "simulateTransaction",
];

function extractMessageText(message) {
  if (!message) return "";
  if (typeof message === "string") return message;
  if (typeof message.content === "string") return message.content;
  if (typeof message.content?.text === "string") return message.content.text;
  return "";
}

function detectChainInText(text, fallback = "solana") {
  if (!text) return resolveChain(fallback);
  const lower = text.toLowerCase();
  for (const chain of HOLOSOL_CHAINS) {
    const re = new RegExp(`\\b${chain.slug}\\b`, "i");
    if (re.test(lower)) return chain;
  }
  const aliasChecks = [
    ["robinhood", /\b(4663|hood)\b/i],
    ["ethereum", /\b(eth)\b/i],
    ["arbitrum", /\b(arb|42161)\b/i],
    ["optimism", /\b(op)\b/i],
    ["polygon", /\b(matic|pol|137)\b/i],
    ["avalanche", /\b(avax|43114)\b/i],
    ["bnb", /\b(bsc)\b/i],
    ["xlayer", /\b(x-layer|okx|196)\b/i],
    ["hyperevm", /\b(hyperliquid|hype|999)\b/i],
    ["solana", /\b(sol)\b/i],
  ];
  for (const [slug, re] of aliasChecks) {
    if (re.test(lower)) return resolveChain(slug);
  }
  return resolveChain(fallback);
}

function detectRpcMethodInText(text, chain) {
  if (!text) return chain?.freeProbeMethod ?? "getSlot";
  const evmMatch = text.match(/\b((?:eth|web3|net|debug|trace)_[A-Za-z0-9_]+)\b/);
  if (evmMatch?.[1]) return evmMatch[1];
  for (const method of KNOWN_SOLANA_METHODS) {
    const re = new RegExp(`\\b${method}\\b`, "i");
    if (re.test(text)) return method;
  }
  if (/block\s*number/i.test(text)) return "eth_blockNumber";
  if (/chain\s*id/i.test(text)) return "eth_chainId";
  if (/gas\s*price/i.test(text)) return "eth_gasPrice";
  if (/slot/i.test(text)) return "getSlot";
  if (/health/i.test(text)) return "getHealth";
  if (/version/i.test(text)) return "getVersion";
  return chain?.family === "evm" ? "eth_blockNumber" : "getSlot";
}

function formatCompactResult(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  const serialized = JSON.stringify(value);
  return serialized.length > 600 ? `${serialized.slice(0, 597)}...` : serialized;
}

export function createHolosolRpcAction(pluginOptions = {}) {
  return {
    name: "HOLOSOL_RPC_CALL",
    similes: [
      "QUERY_HOLOSOL_RPC",
      "RPC_CALL",
      "CALL_BLOCKCHAIN_RPC",
      "SOLANA_RPC",
      "EVM_RPC",
      "MULTICHAIN_RPC",
    ],
    description:
      "Execute a JSON-RPC 2.0 call on any of the 14 Holosol SuperRPC chains (Solana + 13 EVM chains incl. Base, Ethereum, Arbitrum, Optimism, Polygon, Avalanche, BNB, Monad, Sei, X Layer, HyperEVM, Elysium, Robinhood 4663) using Zero-SDK /s/<token> sessions, 5-call free read trial, or x402 v2 auto-payment.",
    examples: [
      [
        {
          name: "{{user1}}",
          content: { text: "Call eth_blockNumber on robinhood via Holosol" },
        },
        {
          name: "{{agent}}",
          content: {
            text: "Holosol RPC robinhood eth_blockNumber succeeded via session: 0x1a2b3c",
            actions: ["HOLOSOL_RPC_CALL"],
          },
        },
      ],
      [
        {
          name: "{{user1}}",
          content: { text: "Query getSlot on solana using Holosol" },
        },
        {
          name: "{{agent}}",
          content: {
            text: "Holosol RPC solana getSlot succeeded via x402: 480900569",
            actions: ["HOLOSOL_RPC_CALL"],
          },
        },
      ],
    ],

    async validate(_runtime, message, _state) {
      const content = message?.content;
      if (content && typeof content === "object" && (content.method || content.rpcMethod)) {
        return true;
      }
      const text = extractMessageText(message);
      if (!text) return false;
      return (
        /\b(holosol|rpc|eth_[a-z0-9_]+|getSlot|getVersion|getHealth|getBalance|getAccountInfo|getMultipleAccounts|getSignaturesForAddress|getBlockHeight|getLatestBlockhash)\b/i.test(
          text
        ) || /\b(block\s*number|chain\s*id|gas\s*price)\b/i.test(text)
      );
    },

    async handler(runtime, message, _state, options = {}, callback) {
      const service = getOrCreateHolosolService(runtime, pluginOptions);
      const text = extractMessageText(message);
      const content = message?.content && typeof message.content === "object" ? message.content : {};

      const chainInput = options.chain ?? content.chain;
      const chain = chainInput
        ? resolveChain(chainInput)
        : detectChainInText(text, service.defaultChain);

      if (!chain) {
        const errText = `Unsupported chain "${chainInput}". Supported 14 chains: ${HOLOSOL_CHAINS.map((c) => c.slug).join(", ")}.`;
        await callback?.({ text: errText, action: "HOLOSOL_RPC_CALL" });
        return { success: false, text: errText, error: errText };
      }

      const method = options.method ?? content.method ?? content.rpcMethod ?? detectRpcMethodInText(text, chain);
      const params = options.params ?? content.params ?? [];

      const res = await service.holosol.rpc(chain.slug, method, params, {
        sessionToken: options.sessionToken,
        autoPay: options.autoPay,
        force402: options.force402,
      });

      if (res.ok) {
        const creditsNote =
          res.meta?.creditsRemaining !== null && res.meta?.creditsRemaining !== undefined
            ? ` | credits=${res.meta.creditsRemaining}`
            : res.meta?.trialRemaining !== null && res.meta?.trialRemaining !== undefined
              ? ` | trialRemaining=${res.meta.trialRemaining}`
              : "";
        const outText = `Holosol RPC ${res.chain} ${res.method} OK (${res.paidVia}${creditsNote}): ${formatCompactResult(res.result)}`;
        await callback?.({ text: outText, action: "HOLOSOL_RPC_CALL", data: res });
        return {
          success: true,
          text: outText,
          values: {
            chain: res.chain,
            method: res.method,
            paidVia: res.paidVia,
            result: res.result,
            creditsRemaining: res.meta?.creditsRemaining ?? null,
            trialRemaining: res.meta?.trialRemaining ?? null,
          },
          data: res,
        };
      }

      if (res.paymentRequired) {
        const acceptCount = res.requirement?.accepts?.length ?? 0;
        const outText =
          `Holosol RPC ${res.chain} ${res.method} returned HTTP 402 (${acceptCount} x402 v2 options). ` +
          `Pay per-call with PAYMENT-SIGNATURE, or claim a Zero-SDK plain URL by sending native gas/USDC/USDT/USDG ` +
          `(Solana: ${HOLOSOL_TREASURY.solana.owner}, EVM: ${HOLOSOL_TREASURY.evm.treasury}) and calling HOLOSOL_CLAIM_SESSION (${res.zeroSdkClaimUrl}).`;
        await callback?.({ text: outText, action: "HOLOSOL_RPC_CALL", data: res });
        return {
          success: false,
          text: outText,
          values: {
            chain: res.chain,
            method: res.method,
            paymentRequired: true,
            zeroSdkClaimUrl: res.zeroSdkClaimUrl,
          },
          data: res,
        };
      }

      const errMsg = res.rpcError?.message ?? `HTTP ${res.status}`;
      const outText = `Holosol RPC ${res.chain} ${res.method} failed: ${errMsg}`;
      await callback?.({ text: outText, action: "HOLOSOL_RPC_CALL", data: res });
      return { success: false, text: outText, error: errMsg, data: res };
    },
  };
}

export function createHolosolClaimAction(pluginOptions = {}) {
  return {
    name: "HOLOSOL_CLAIM_SESSION",
    similes: [
      "CLAIM_HOLOSOL_SESSION",
      "X402_CLAIM",
      "TOP_UP_HOLOSOL",
      "ACTIVATE_HOLOSOL_URL",
      "CLAIM_PLAIN_RPC_URL",
    ],
    description:
      "Claim a universal Zero-SDK Holosol plain-URL session (POST /x402/claim -> /s/<token> for Solana and /s/<token>/evm/<chain> for all 13 EVM chains) from a funding transaction on any of the 14 chains (native gas, USDC, USDT, USDG, or NOFLOWERS).",
    examples: [
      [
        {
          name: "{{user1}}",
          content: {
            text: "Claim Holosol session on base for tx 0x1111111111111111111111111111111111111111111111111111111111111111",
          },
        },
        {
          name: "{{agent}}",
          content: {
            text: "Claimed Holosol Zero-SDK session on base (20000 credits). Active plain URLs: https://holosol.xyz/s/tok_demo and https://holosol.xyz/s/tok_demo/evm/base",
            actions: ["HOLOSOL_CLAIM_SESSION"],
          },
        },
      ],
    ],

    async validate(_runtime, message, _state) {
      const content = message?.content;
      if (content && typeof content === "object" && (content.txHash || content.txSig)) {
        return true;
      }
      const text = extractMessageText(message);
      if (!text) return false;
      return /\b(claim|x402\/claim|top\s*up|session\s*url|plain\s*url)\b/i.test(text) && (
        /\bholosol\b/i.test(text) || EVM_TX_RE.test(text) || SOL_SIG_RE.test(text)
      );
    },

    async handler(runtime, message, _state, options = {}, callback) {
      const service = getOrCreateHolosolService(runtime, pluginOptions);
      const text = extractMessageText(message);
      const content = message?.content && typeof message.content === "object" ? message.content : {};

      const evmMatch = text.match(EVM_TX_RE);
      const solMatch = text.match(SOL_SIG_RE);
      const txRef =
        options.txHash ??
        options.txSig ??
        content.txHash ??
        content.txSig ??
        evmMatch?.[1] ??
        solMatch?.[1] ??
        "";

      const fallbackChain = evmMatch ? "base" : service.defaultChain;
      const chainInput = options.chain ?? content.chain;
      const chain = chainInput ? resolveChain(chainInput) : detectChainInText(text, fallbackChain);

      if (!chain) {
        const errText = `Unsupported chain "${chainInput}" for /x402/claim.`;
        await callback?.({ text: errText, action: "HOLOSOL_CLAIM_SESSION" });
        return { success: false, text: errText, error: errText };
      }
      if (!txRef) {
        const errText =
          `Provide a transaction signature (Solana) or 0x txHash (EVM) to claim via POST ${service.holosol.baseUrl}/x402/claim. ` +
          `Send SOL/USDC/USDT/USDG to ${HOLOSOL_TREASURY.solana.owner} or EVM native/USDC/USDT/USDG to ${HOLOSOL_TREASURY.evm.treasury}.`;
        await callback?.({ text: errText, action: "HOLOSOL_CLAIM_SESSION" });
        return { success: false, text: errText, error: "missing_tx_ref" };
      }

      let claimed;
      try {
        claimed = await service.holosol.claimSession({
          chain: chain.slug,
          txHash: chain.family === "evm" ? txRef : undefined,
          txSig: chain.family === "solana" ? txRef : undefined,
        });
      } catch (err) {
        const errText = `Holosol /x402/claim validation error: ${err.message}`;
        await callback?.({ text: errText, action: "HOLOSOL_CLAIM_SESSION" });
        return { success: false, text: errText, error: err.message };
      }

      if (!claimed.ok) {
        const errText = `Holosol /x402/claim failed on ${claimed.chain} (HTTP ${claimed.status}): ${claimed.error}`;
        await callback?.({ text: errText, action: "HOLOSOL_CLAIM_SESSION", data: claimed });
        return { success: false, text: errText, error: claimed.error, data: claimed };
      }

      const creditsStr = claimed.credits !== null ? `${claimed.credits} credits` : "active";
      const outText =
        `Claimed Holosol Zero-SDK session on ${claimed.chain} (${creditsStr}). ` +
        `Solana URL: ${claimed.solanaUrl} | Active chain URL: ${claimed.sessionUrl}`;
      await callback?.({ text: outText, action: "HOLOSOL_CLAIM_SESSION", data: claimed });
      return {
        success: true,
        text: outText,
        values: {
          chain: claimed.chain,
          token: claimed.token,
          credits: claimed.credits,
          solanaUrl: claimed.solanaUrl,
          evmUrls: claimed.evmUrls,
          sessionUrl: claimed.sessionUrl,
        },
        data: claimed,
      };
    },
  };
}

export function createFtlLpFeedAction(pluginOptions = {}) {
  return {
    name: "HOLOSOL_FTL_LP_FEED",
    similes: [
      "GET_FTL_FEED",
      "SOLANA_LP_FEED",
      "HOT_LP_TOKENS",
      "FTL_VENUES",
      "FTL_COMPOSER_STATUS",
      "FTL_LP_ZAP",
    ],
    description:
      "Query the FTL 37-DEX Solana LP firehose (https://ftl.holosol.xyz): live LP add/remove feed (optional venue filter), hot LP tokens, all 37 indexed DEX venues, wallet leaderboard, stream status, and mainnet lp-zap v4 Composer health/quotes.",
    examples: [
      [
        {
          name: "{{user1}}",
          content: { text: "Show the hottest Solana LP tokens on FTL" },
        },
        {
          name: "{{agent}}",
          content: {
            text: "FTL hot LP tokens (top 2): ZK256 (score 96, 91 LP wallets, 622 events); KABOSU (score 12, 3 LP wallets, 5 events)",
            actions: ["HOLOSOL_FTL_LP_FEED"],
          },
        },
      ],
    ],

    async validate(_runtime, message, _state) {
      const content = message?.content;
      if (content && typeof content === "object" && (content.ftlMode || content.venue)) {
        return true;
      }
      const text = extractMessageText(message);
      if (!text) return false;
      return /\b(ftl|lp\s*feed|hot\s*tokens?|37\s*dex|lp-zap|meteora-dlmm|raydium-clmm|pumpswap|composer)\b/i.test(
        text
      );
    },

    async handler(runtime, message, _state, options = {}, callback) {
      const service = getOrCreateHolosolService(runtime, pluginOptions);
      const text = extractMessageText(message);
      const content = message?.content && typeof message.content === "object" ? message.content : {};

      let mode = options.mode ?? content.ftlMode ?? content.mode ?? null;
      if (!mode) {
        if (/\bhot\b/i.test(text)) mode = "hot";
        else if (/\b(venues?|dexs?|37)\b/i.test(text)) mode = "venues";
        else if (/\b(leaderboard|wallets?)\b/i.test(text)) mode = "wallets";
        else if (/\b(composer|lp-zap)\b/i.test(text)) mode = "composer";
        else if (/\bstatus\b/i.test(text)) mode = "status";
        else mode = "feed";
      }

      const limit = Number(options.limit ?? content.limit) || 10;
      let venue = options.venue ?? content.venue ?? null;
      if (!venue && text) {
        const venueMatch = text.match(
          /\b(meteora-dlmm|meteora-damm-v2|meteora-damm|meteora-dbc|raydium-clmm|raydium-cpmm|raydium-amm|orca|pumpswap|pumpfun|pancakeswap-clmm|byreal-clmm)\b/i
        );
        if (venueMatch?.[1]) venue = venueMatch[1].toLowerCase();
      }

      let res;
      let outText = "";

      if (mode === "hot") {
        res = await service.ftl.getHotTokens({ limit });
        if (res.ok && Array.isArray(res.data)) {
          const rows = res.data
            .slice(0, limit)
            .map(
              (t) =>
                `${t.symbol || t.address?.slice(0, 6)} (score=${t.score ?? "?"}, lps=${t.lpWallets ?? "?"}, events=${t.events ?? "?"})`
            );
          outText = `FTL hot LP tokens (${rows.length}): ${rows.join("; ") || "none"}`;
        }
      } else if (mode === "venues") {
        res = await service.ftl.getVenues();
        if (res.ok) {
          const venues = Array.isArray(res.data?.venues) ? res.data.venues : [];
          const count = res.data?.count ?? venues.length;
          const names = venues.slice(0, 12).map((v) => v.venue).join(", ");
          outText = `FTL indexed Solana DEX venues (${count}): ${names}${venues.length > 12 ? ", ..." : ""}`;
        }
      } else if (mode === "wallets") {
        res = await service.ftl.getWalletLeaderboard({ limit });
        if (res.ok) {
          const wallets = Array.isArray(res.data) ? res.data : res.data?.wallets ?? [];
          outText = `FTL active LP wallets (${wallets.length} returned)`;
        }
      } else if (mode === "composer") {
        res = await service.ftl.getComposerHealth();
        if (res.ok) {
          const prog = res.data?.programId ?? FTL_LP_ZAP_PROGRAM_ID;
          const feeBps = res.data?.feeBps ?? 1;
          outText = `FTL lp-zap v4 Composer ready: program=${prog}, feeBps=${feeBps} (0 custody unsigned v0 txs)`;
        }
      } else if (mode === "status") {
        res = await service.ftl.getStatus();
        if (res.ok) {
          const lanes = Array.isArray(res.data?.lanes) ? res.data.lanes : [];
          const active = lanes.filter((l) => l.connected);
          const slot = active[0]?.lastSlot ?? "n/a";
          outText = `FTL status: ${active.length}/${lanes.length} lanes connected, lastSlot=${slot}`;
        }
      } else {
        res = await service.ftl.getFeed({ limit, venue: venue ?? undefined });
        if (res.ok && Array.isArray(res.data)) {
          const items = res.data
            .slice(0, limit)
            .map(
              (ev) =>
                `${ev.venue}:${ev.kind} ${ev.tokenMeta?.symbol || ev.token?.slice(0, 6)} (${ev.quoteUi ?? "?"} quote, slot ${ev.slot ?? "?"})`
            );
          const venueTag = venue ? ` venue=${venue}` : "";
          outText = `FTL live LP feed${venueTag} (${items.length} events): ${items.join("; ") || "empty"}`;
        }
      }

      if (!res || !res.ok) {
        const errMsg = res?.error ?? "FTL request failed";
        outText = `FTL ${mode} query failed: ${errMsg}`;
        await callback?.({ text: outText, action: "HOLOSOL_FTL_LP_FEED", data: res });
        return { success: false, text: outText, error: errMsg, data: res };
      }

      await callback?.({ text: outText, action: "HOLOSOL_FTL_LP_FEED", data: res.data });
      return {
        success: true,
        text: outText,
        values: { mode, venue, count: Array.isArray(res.data) ? res.data.length : undefined },
        data: res.data,
      };
    },
  };
}

export function createHolosolDiscoverAction(pluginOptions = {}) {
  return {
    name: "HOLOSOL_DISCOVER_CHAINS",
    similes: ["LIST_HOLOSOL_CHAINS", "HOLOSOL_STATUS", "PROBE_HOLOSOL_CHAIN"],
    description:
      "List all 14 supported Holosol SuperRPC chains, uncapped limits, active Zero-SDK session URLs, or run a free 0-credit chain probe (getVersion / eth_chainId).",
    examples: [
      [
        {
          name: "{{user1}}",
          content: { text: "List all Holosol chains and limits" },
        },
        {
          name: "{{agent}}",
          content: {
            text: "Holosol supports 14 chains: solana, ethereum, base, arbitrum, optimism, polygon, avalanche, bnb, monad, sei, xlayer, hyperevm, elysium, robinhood.",
            actions: ["HOLOSOL_DISCOVER_CHAINS"],
          },
        },
      ],
    ],

    async validate(_runtime, message, _state) {
      const content = message?.content;
      if (content && typeof content === "object" && content.probe) return true;
      const text = extractMessageText(message);
      if (!text) return false;
      return /\bholosol\b/i.test(text) && /\b(chains?|list|status|probe|limits?|urls?)\b/i.test(text);
    },

    async handler(runtime, message, _state, options = {}, callback) {
      const service = getOrCreateHolosolService(runtime, pluginOptions);
      const text = extractMessageText(message);
      const content = message?.content && typeof message.content === "object" ? message.content : {};

      const shouldProbe = Boolean(options.probe ?? content.probe ?? /\bprobe\b/i.test(text));
      if (shouldProbe) {
        const chainInput = options.chain ?? content.chain;
        const chain = chainInput
          ? resolveChain(chainInput)
          : detectChainInText(text, service.defaultChain);
        const probeRes = await service.holosol.probeChain(chain.slug);
        const outText = probeRes.ok
          ? `Holosol free probe ${probeRes.chain} (${probeRes.method}) OK: ${formatCompactResult(probeRes.result)}`
          : `Holosol free probe ${probeRes.chain} failed: HTTP ${probeRes.status}`;
        await callback?.({ text: outText, action: "HOLOSOL_DISCOVER_CHAINS", data: probeRes });
        return { success: probeRes.ok, text: outText, values: { chain: probeRes.chain }, data: probeRes };
      }

      const summary = service.holosol.getSummary();
      const slugs = HOLOSOL_CHAINS.map((c) => c.slug).join(", ");
      const sessionLine = summary.hasSessionToken
        ? `Active Zero-SDK session: ${summary.sessionUrls.solana} (credits=${summary.lastCreditsRemaining ?? "unknown"})`
        : "No Zero-SDK session active (5-call free read trial + x402 v2 + /x402/claim available)";
      const outText =
        `Holosol SuperRPC (${summary.chainCount} chains): ${slugs}. ` +
        `Uncapped limits: 10k getMultipleAccounts, 10k getSignatureStatuses, 10k getSignaturesForAddress, 5M getBlocks, 500k eth_getLogs, 500 batch. ` +
        sessionLine;

      await callback?.({ text: outText, action: "HOLOSOL_DISCOVER_CHAINS", data: summary });
      return {
        success: true,
        text: outText,
        values: {
          chainCount: summary.chainCount,
          chains: HOLOSOL_CHAINS.map((c) => c.slug),
          hasSessionToken: summary.hasSessionToken,
          sessionUrls: summary.sessionUrls,
        },
        data: { summary, chains: HOLOSOL_CHAINS },
      };
    },
  };
}
