import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FTL_LP_ZAP_PROGRAM_ID,
  FtlClient,
  HOLOSOL_CHAINS,
  HOLOSOL_SERVICE_TYPE,
  HolosolClient,
  HolosolService,
  buildAllSessionUrls,
  buildRpcUrl,
  createHolosolPlugin,
  encodeBase64Json,
  holosolPlugin,
  parsePaymentRequired,
  resolveChain,
  selectPaymentOption,
  validateSessionToken,
} from "../src/index.mjs";

function makeJsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function make402Response(chainUrl = "https://holosol.xyz/rpc") {
  const requirement = {
    x402Version: 2,
    error: "PAYMENT-SIGNATURE header or funded session token required",
    resource: { url: chainUrl, mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        amount: "100",
        asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        payTo: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
        maxTimeoutSeconds: 60,
        extra: {
          feePayer: "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq",
          facilitator: "https://facilitator.ultravioletadao.xyz",
          symbol: "USDC",
          decimals: 6,
        },
      },
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "100",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1",
        maxTimeoutSeconds: 60,
        extra: {
          facilitator: "https://facilitator.kobaru.io",
          symbol: "USDC",
          decimals: 6,
        },
      },
    ],
  };

  return makeJsonResponse(
    { jsonrpc: "2.0", id: 1, error: { code: 402, message: "Payment Required" } },
    402,
    { "PAYMENT-REQUIRED": encodeBase64Json(requirement) }
  );
}

describe("14-Chain Registry & URL Builders", () => {
  it("exposes exactly 14 Holosol chains with Solana + 13 EVM chains including Robinhood 4663", () => {
    assert.equal(HOLOSOL_CHAINS.length, 14);
    const slugs = HOLOSOL_CHAINS.map((c) => c.slug);
    assert.deepEqual(slugs, [
      "solana",
      "ethereum",
      "base",
      "arbitrum",
      "optimism",
      "polygon",
      "avalanche",
      "bnb",
      "monad",
      "sei",
      "xlayer",
      "hyperevm",
      "elysium",
      "robinhood",
    ]);

    const robinhood = resolveChain("robinhood");
    assert.equal(robinhood.chainId, 4663);
    assert.equal(robinhood.chainIdHex, "0x1237");
    assert.equal(robinhood.caip2, "eip155:4663");
  });

  it("resolves aliases, numeric chain IDs, hex chain IDs, and CAIP-2 identifiers", () => {
    assert.equal(resolveChain("sol")?.slug, "solana");
    assert.equal(resolveChain("eth")?.slug, "ethereum");
    assert.equal(resolveChain(8453)?.slug, "base");
    assert.equal(resolveChain("0xa4b1")?.slug, "arbitrum");
    assert.equal(resolveChain("op")?.slug, "optimism");
    assert.equal(resolveChain("matic")?.slug, "polygon");
    assert.equal(resolveChain("avax")?.slug, "avalanche");
    assert.equal(resolveChain("bsc")?.slug, "bnb");
    assert.equal(resolveChain("4663")?.slug, "robinhood");
    assert.equal(resolveChain("hood")?.slug, "robinhood");
    assert.equal(resolveChain("eip155:999")?.slug, "hyperevm");
    assert.equal(resolveChain("eip155:99901")?.slug, "elysium");
    assert.equal(resolveChain("unknown-chain"), null);
  });

  it("builds direct and Zero-SDK /s/<token> URLs for all 14 chains", () => {
    const token = "hs_live_token_987654321";
    for (const chain of HOLOSOL_CHAINS) {
      const direct = buildRpcUrl(chain.slug);
      const session = buildRpcUrl(chain.slug, { sessionToken: token });
      if (chain.family === "solana") {
        assert.equal(direct, "https://holosol.xyz/rpc");
        assert.equal(session, `https://holosol.xyz/s/${token}`);
      } else {
        assert.equal(direct, `https://holosol.xyz/evm/${chain.slug}`);
        assert.equal(session, `https://holosol.xyz/s/${token}/evm/${chain.slug}`);
      }
    }

    const all = buildAllSessionUrls(token, "https://holosol.xyz/");
    assert.equal(all.solana, `https://holosol.xyz/s/${token}`);
    assert.equal(Object.keys(all.evm).length, 13);
    assert.equal(all.evm.robinhood, `https://holosol.xyz/s/${token}/evm/robinhood`);
  });

  it("rejects path traversal and malformed session tokens", () => {
    assert.throws(() => validateSessionToken("../../etc/passwd"));
    assert.throws(() => validateSessionToken("tok/../../admin"));
    assert.throws(() => validateSessionToken("short"));
    assert.throws(() => validateSessionToken("has space token 123"));
    assert.equal(validateSessionToken("hs_valid_tok-01.abc"), "hs_valid_tok-01.abc");
  });
});

describe("x402 v2 Protocol Helpers & HolosolClient", () => {
  it("parses PAYMENT-REQUIRED header and selects preferred option", () => {
    const res402 = make402Response();
    const req = parsePaymentRequired(res402);
    assert.equal(req.x402Version, 2);
    assert.equal(req.source, "header");
    assert.equal(req.accepts.length, 2);

    const solOpt = selectPaymentOption(req);
    assert.equal(solOpt.network, "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");

    const baseOpt = selectPaymentOption(req, { preferredNetwork: "eip155:8453" });
    assert.equal(baseOpt.network, "eip155:8453");
    assert.equal(baseOpt.extra.facilitator, "https://facilitator.kobaru.io");
  });

  it("performs automatic x402 v2 402 -> sign -> retry -> 200 with PAYMENT-RESPONSE receipt", async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      if (!init.headers["PAYMENT-SIGNATURE"]) {
        return make402Response(url);
      }
      const receipt = encodeBase64Json({ settled: true, txSig: "5xReceiptSigMock" });
      return makeJsonResponse(
        { jsonrpc: "2.0", id: 1, result: 480900569 },
        200,
        { "PAYMENT-RESPONSE": receipt }
      );
    };

    let signerCalled = 0;
    const client = new HolosolClient({
      fetch: mockFetch,
      paymentSigner: async ({ selectedOption, chain }) => {
        signerCalled += 1;
        assert.equal(chain.slug, "solana");
        assert.equal(selectedOption.extra.symbol, "USDC");
        return { x402Version: 2, scheme: "exact", payload: { signature: "mock_sig_123" } };
      },
    });

    const out = await client.rpc("solana", "getSlot", []);
    assert.equal(out.ok, true);
    assert.equal(out.paidVia, "x402");
    assert.equal(out.result, 480900569);
    assert.equal(signerCalled, 1);
    assert.equal(calls.length, 2);
    assert.ok(calls[1].headers["PAYMENT-SIGNATURE"]);
    assert.equal(out.meta.paymentReceipt.txSig, "5xReceiptSigMock");
  });

  it("claims Zero-SDK /x402/claim session and routes subsequent calls across all 14 chains via /s/<token>", async () => {
    const seenUrls = [];
    const seenBodies = [];
    const mockFetch = async (url, init) => {
      seenUrls.push(url);
      seenBodies.push(JSON.parse(init.body));

      if (url.endsWith("/x402/claim")) {
        return makeJsonResponse({
          token: "hs_zero_sdk_session_01",
          credits: 20000,
          usdValue: 1.0,
          asset: "USDC",
          sessionUrl: "https://holosol.xyz/s/hs_zero_sdk_session_01",
        });
      }
      return makeJsonResponse(
        { jsonrpc: "2.0", id: 1, result: "0x1237" },
        200,
        { "X-Holosol-Credits-Remaining": "19998" }
      );
    };

    const client = new HolosolClient({ fetch: mockFetch });
    const txHash = "0x" + "ab".repeat(32);
    const claimed = await client.claimSession({ chain: "base", txHash });
    assert.equal(claimed.ok, true);
    assert.equal(claimed.token, "hs_zero_sdk_session_01");
    assert.equal(claimed.credits, 20000);
    assert.equal(claimed.solanaUrl, "https://holosol.xyz/s/hs_zero_sdk_session_01");
    assert.equal(claimed.evmUrls.robinhood, "https://holosol.xyz/s/hs_zero_sdk_session_01/evm/robinhood");
    assert.deepEqual(seenBodies[0], { chain: "base", txHash });

    const rpcRes = await client.rpc("robinhood", "eth_chainId", []);
    assert.equal(rpcRes.ok, true);
    assert.equal(rpcRes.paidVia, "session");
    assert.equal(rpcRes.url, "https://holosol.xyz/s/hs_zero_sdk_session_01/evm/robinhood");
    assert.equal(rpcRes.meta.creditsRemaining, 19998);
    assert.equal(client.lastCreditsRemaining, 19998);
  });

  it("falls back from exhausted /s/<token> session (402) to x402 v2 payment on direct endpoint", async () => {
    const seenUrls = [];
    const mockFetch = async (url, init) => {
      seenUrls.push(url);
      if (url.includes("/s/")) {
        return make402Response("https://holosol.xyz/evm/base");
      }
      assert.ok(init.headers["PAYMENT-SIGNATURE"]);
      return makeJsonResponse({ jsonrpc: "2.0", id: 1, result: "0x10" }, 200);
    };

    const client = new HolosolClient({
      sessionToken: "hs_empty_session_001",
      fetch: mockFetch,
      paymentSigner: async () => ({ x402Version: 2, payload: { sig: "fallback" } }),
    });

    const out = await client.rpc("base", "eth_blockNumber", []);
    assert.equal(out.ok, true);
    assert.equal(out.paidVia, "x402");
    assert.deepEqual(seenUrls, [
      "https://holosol.xyz/s/hs_empty_session_001/evm/base",
      "https://holosol.xyz/evm/base",
    ]);
  });

  it("handles 5-call free read trial headers, replay 409 on claim, and batch size enforcement", async () => {
    const mockFetch = async (url) => {
      if (url.endsWith("/x402/claim")) {
        return makeJsonResponse({ error: "Transaction already claimed" }, 409);
      }
      return makeJsonResponse(
        { jsonrpc: "2.0", id: 1, result: 42 },
        200,
        { "X-Holosol-Trial-Remaining": "4" }
      );
    };

    const client = new HolosolClient({ fetch: mockFetch });
    const trialRes = await client.rpc("solana", "getSlot", []);
    assert.equal(trialRes.ok, true);
    assert.equal(trialRes.paidVia, "free-trial");
    assert.equal(trialRes.meta.trialRemaining, 4);

    const replay = await client.claimSession({ chain: "solana", txSig: "5".repeat(88) });
    assert.equal(replay.ok, false);
    assert.equal(replay.status, 409);
    assert.match(replay.error, /already claimed/i);

    const oversized = Array.from({ length: 501 }, () => ({ method: "getSlot", params: [] }));
    await assert.rejects(() => client.rpcBatch("solana", oversized), /up to 500/);
  });
});

describe("FTL 37-DEX Client", () => {
  it("queries feed with venue filter, hot tokens, 37 venues, status, and composer health", async () => {
    const seen = [];
    const mockFetch = async (url) => {
      seen.push(url);
      if (url.includes("/api/feed")) {
        return makeJsonResponse([
          { venue: "meteora-dlmm", kind: "liq_add", quoteUi: 12.5, slot: 480900600, tokenMeta: { symbol: "ZK256" } },
        ]);
      }
      if (url.includes("/api/tokens/hot")) {
        return makeJsonResponse([{ symbol: "ZK256", score: 96, lpWallets: 91, events: 622 }]);
      }
      if (url.includes("/api/venues/solana")) {
        return makeJsonResponse({
          count: 37,
          venues: Array.from({ length: 37 }, (_, i) => ({ venue: `dex-${i + 1}`, program: `Prog${i + 1}` })),
        });
      }
      if (url.includes("/api/composer/health")) {
        return makeJsonResponse({ programId: FTL_LP_ZAP_PROGRAM_ID, feeBps: 1, ok: true });
      }
      return makeJsonResponse({ lanes: [{ lane: "geyser-primary", connected: true, lastSlot: 480900600, filterPrograms: 37 }] });
    };

    const ftl = new FtlClient({ fetch: mockFetch });
    const feed = await ftl.getFeed({ venue: "meteora-dlmm", limit: 5 });
    assert.equal(feed.ok, true);
    assert.equal(feed.data.length, 1);
    assert.match(seen[0], /venue=meteora-dlmm/);

    const hot = await ftl.getHotTokens({ limit: 3 });
    assert.equal(hot.data[0].symbol, "ZK256");

    const venues = await ftl.getVenues();
    assert.equal(venues.data.count, 37);

    const composer = await ftl.getComposerHealth();
    assert.equal(composer.data.programId, FTL_LP_ZAP_PROGRAM_ID);

    await assert.rejects(() => ftl.getFeed({ venue: "<img src=x onerror=1>" }), /Invalid FTL venue slug/);
  });
});

describe("ElizaOS Plugin Integration (Actions, Providers, Service)", () => {
  it("exports a valid ElizaOS plugin shape with 4 actions, 2 providers, and HolosolService", () => {
    assert.equal(holosolPlugin.name, "@holosol/plugin-eliza");
    assert.equal(holosolPlugin.actions.length, 4);
    assert.equal(holosolPlugin.providers.length, 2);
    assert.equal(holosolPlugin.services.length, 1);
    assert.equal(holosolPlugin.services[0].serviceType, HOLOSOL_SERVICE_TYPE);

    for (const action of holosolPlugin.actions) {
      assert.equal(typeof action.name, "string");
      assert.ok(Array.isArray(action.similes) && action.similes.length > 0);
      assert.equal(typeof action.validate, "function");
      assert.equal(typeof action.handler, "function");
    }
    for (const provider of holosolPlugin.providers) {
      assert.equal(typeof provider.name, "string");
      assert.equal(typeof provider.get, "function");
    }
  });

  it("shares session state across HOLOSOL_CLAIM_SESSION -> HOLOSOL_RPC_CALL -> HOLOSOL_RPC_CONTEXT provider", async () => {
    const requests = [];
    const mockFetch = async (url, init) => {
      requests.push(url);
      if (url.endsWith("/x402/claim")) {
        return makeJsonResponse({
          token: "hs_eliza_shared_tok_99",
          credits: 50000,
          usdValue: 2.5,
        });
      }
      if (url.includes("/s/hs_eliza_shared_tok_99/evm/robinhood")) {
        const body = JSON.parse(init.body);
        assert.equal(body.method, "eth_blockNumber");
        return makeJsonResponse(
          { jsonrpc: "2.0", id: 1, result: "0xabcdef" },
          200,
          { "X-Holosol-Credits-Remaining": "49998" }
        );
      }
      return make402Response(url);
    };

    const settings = new Map();
    const runtime = {
      getSetting: (k) => settings.get(k),
      getService: () => null,
    };

    const plugin = createHolosolPlugin({ fetch: mockFetch });
    await plugin.init({}, runtime);

    const claimAction = plugin.actions.find((a) => a.name === "HOLOSOL_CLAIM_SESSION");
    const rpcAction = plugin.actions.find((a) => a.name === "HOLOSOL_RPC_CALL");
    const rpcProvider = plugin.providers.find((p) => p.name === "HOLOSOL_RPC_CONTEXT");

    const evmTx = "0x" + "cd".repeat(32);
    const claimMsg = { content: { text: `Claim Holosol session on base for ${evmTx}` } };
    assert.equal(await claimAction.validate(runtime, claimMsg), true);

    const callbacks = [];
    const claimRes = await claimAction.handler(runtime, claimMsg, {}, {}, (c) => callbacks.push(c));
    assert.equal(claimRes.success, true);
    assert.equal(claimRes.values.token, "hs_eliza_shared_tok_99");
    assert.equal(callbacks.length, 1);

    const rpcMsg = { content: { text: "Call eth_blockNumber on robinhood via Holosol" } };
    assert.equal(await rpcAction.validate(runtime, rpcMsg), true);
    const rpcRes = await rpcAction.handler(runtime, rpcMsg, {}, {}, (c) => callbacks.push(c));
    assert.equal(rpcRes.success, true);
    assert.equal(rpcRes.values.chain, "robinhood");
    assert.equal(rpcRes.values.paidVia, "session");
    assert.equal(rpcRes.values.result, "0xabcdef");
    assert.equal(rpcRes.values.creditsRemaining, 49998);

    const ctx = await rpcProvider.get(runtime, rpcMsg, {});
    assert.equal(ctx.values.holosolHasSession, true);
    assert.equal(ctx.values.holosolCreditsRemaining, 49998);
    assert.match(ctx.text, /Zero-SDK session active/);
    assert.equal(String(ctx), ctx.text);
  });

  it("runs HOLOSOL_FTL_LP_FEED action + caches HOLOSOL_FTL_LP_FEED provider + degrades gracefully on error", async () => {
    let fetchCount = 0;
    let shouldFail = false;
    const mockFetch = async (url) => {
      fetchCount += 1;
      if (shouldFail) throw new Error("network down");
      if (url.includes("/api/feed")) {
        return makeJsonResponse([
          { venue: "orca", kind: "liq_add", quoteUi: 5.5, slot: 480900700, tokenMeta: { symbol: "SOLX" } },
        ]);
      }
      if (url.includes("/api/tokens/hot")) {
        return makeJsonResponse([{ symbol: "SOLX", score: 88, lpWallets: 24, events: 140 }]);
      }
      return makeJsonResponse({
        lanes: [{ lane: "geyser-primary", connected: true, lastSlot: 480900700, filterPrograms: 37 }],
      });
    };

    const runtime = { getSetting: () => undefined };
    const plugin = createHolosolPlugin({ fetch: mockFetch, ftlProviderCacheMs: 60000 });
    const ftlAction = plugin.actions.find((a) => a.name === "HOLOSOL_FTL_LP_FEED");
    const ftlProvider = plugin.providers.find((p) => p.name === "HOLOSOL_FTL_LP_FEED");

    const msg = { content: { text: "Show hot LP tokens on FTL" } };
    assert.equal(await ftlAction.validate(runtime, msg), true);
    const actionRes = await ftlAction.handler(runtime, msg);
    assert.equal(actionRes.success, true);
    assert.match(actionRes.text, /SOLX/);

    const countBeforeProvider = fetchCount;
    const snap1 = await ftlProvider.get(runtime);
    const snap2 = await ftlProvider.get(runtime);
    assert.equal(snap1.values.ftlConnected, true);
    assert.equal(snap1.values.ftlLpZapProgramId, FTL_LP_ZAP_PROGRAM_ID);
    assert.match(snap1.text, /37-DEX Solana LP Feed/);
    assert.equal(snap2, snap1);
    assert.equal(fetchCount - countBeforeProvider, 3);

    // Fresh runtime with failing fetch should degrade gracefully without throwing
    shouldFail = true;
    const failingRuntime = { getSetting: () => undefined };
    const degraded = await ftlProvider.get(failingRuntime);
    assert.equal(degraded.values.ftlConnected, false);
    assert.match(degraded.text, /Temporarily unavailable/);
  });

  it("supports HOLOSOL_DISCOVER_CHAINS listing and free 0-credit chain probing", async () => {
    const mockFetch = async (url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.method, "eth_chainId");
      assert.equal(url, "https://holosol.xyz/evm/robinhood");
      return makeJsonResponse({ jsonrpc: "2.0", id: 1, result: "0x1237" }, 200);
    };

    const runtime = { getSetting: () => undefined };
    const plugin = createHolosolPlugin({ fetch: mockFetch });
    const discover = plugin.actions.find((a) => a.name === "HOLOSOL_DISCOVER_CHAINS");

    const listRes = await discover.handler(runtime, { content: { text: "list holosol chains" } });
    assert.equal(listRes.success, true);
    assert.equal(listRes.values.chainCount, 14);
    assert.match(listRes.text, /robinhood/);

    const probeRes = await discover.handler(runtime, { content: { text: "probe robinhood on holosol" } });
    assert.equal(probeRes.success, true);
    assert.match(probeRes.text, /0x1237/);

    const service = await HolosolService.start(runtime, { fetch: mockFetch });
    await service.stop();
  });
});
