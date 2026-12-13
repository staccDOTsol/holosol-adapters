import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FtlFeedTool,
  HOLOSOL_CHAINS,
  HolosolClaimTool,
  HolosolMcpLoader,
  HolosolRpcTool,
  HolosolSessionStore,
  buildAllSessionUrls,
  buildHolosolRpcUrl,
  createHolosolLangChainTools,
  createHolosolLangGraphToolkit,
  decodeBase64Json,
  encodeBase64Json,
  resolveHolosolChain,
} from "../index.ts";

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

function createMockFetch(
  handler: (call: RecordedCall) => Response | Promise<Response>,
): { fetchImpl: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const hdrObj: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        hdrObj[k.toLowerCase()] = v;
      });
    }
    const body = typeof init?.body === "string" ? init.body : null;
    const rec: RecordedCall = { url, method, headers: hdrObj, body };
    calls.push(rec);
    return handler(rec);
  };
  return { fetchImpl, calls };
}

describe("Holosol 14-chain registry and Zero-SDK URLs", () => {
  it("contains all 14 chains including Robinhood 4663 and resolves aliases", () => {
    assert.equal(HOLOSOL_CHAINS.length, 14);
    assert.equal(resolveHolosolChain("solana").rpcPath, "/rpc");
    assert.equal(resolveHolosolChain("4663").slug, "robinhood");
    assert.equal(resolveHolosolChain("0x1237").slug, "robinhood");
    assert.equal(resolveHolosolChain("eip155:8453").slug, "base");
    assert.equal(resolveHolosolChain("bsc").slug, "bnb");

    assert.equal(
      buildHolosolRpcUrl("solana", { sessionToken: "tok_abc12345" }),
      "https://holosol.xyz/s/tok_abc12345",
    );
    assert.equal(
      buildHolosolRpcUrl("robinhood", { sessionToken: "tok_abc12345" }),
      "https://holosol.xyz/s/tok_abc12345/evm/robinhood",
    );

    const allUrls = buildAllSessionUrls("tok_abc12345");
    assert.equal(Object.keys(allUrls).length, 14);
    assert.equal(allUrls.solana, "https://holosol.xyz/s/tok_abc12345");
    assert.equal(allUrls.base, "https://holosol.xyz/s/tok_abc12345/evm/base");
    assert.equal(allUrls.robinhood, "https://holosol.xyz/s/tok_abc12345/evm/robinhood");

    assert.throws(() => resolveHolosolChain("unknown-chain"), /Unsupported Holosol chain/);
    assert.throws(
      () => buildHolosolRpcUrl("solana", { sessionToken: "../../etc/passwd" }),
      /Invalid Holosol session token/,
    );
  });
});

describe("HolosolRpcTool (x402 v2 + Zero-SDK /s/<token> + 5-call trial)", () => {
  it("handles free probes and tracks 5-call free read trial remaining", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1237" }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-holosol-trial-remaining": "4",
        },
      }),
    );

    const tool = new HolosolRpcTool({ fetchImpl });
    const raw = await tool.invoke({ chain: "robinhood", method: "eth_chainId", params: [] });
    const res = JSON.parse(raw);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://holosol.xyz/evm/robinhood");
    assert.equal(res.ok, true);
    assert.equal(res.chain, "robinhood");
    assert.equal(res.result, "0x1237");
    assert.equal(res.authMode, "free-or-trial");
    assert.equal(res.trialRemaining, 4);
  });

  it("returns structured x402 v2 quote and Zero-SDK guide on 402 when unsigned", async () => {
    const paymentReq = {
      x402Version: 2,
      error: "Payment required",
      accepts: [
        {
          scheme: "exact",
          network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
          amount: "100",
          asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          payTo: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
        },
      ],
    };

    const { fetchImpl } = createMockFetch(() =>
      new Response(JSON.stringify({ error: "Payment required" }), {
        status: 402,
        headers: {
          "content-type": "application/json",
          "payment-required": encodeBase64Json(paymentReq),
        },
      }),
    );

    const tool = new HolosolRpcTool({ fetchImpl });
    const res = JSON.parse(
      await tool.invoke({
        chain: "solana",
        method: "getMultipleAccounts",
        params: [["11111111111111111111111111111111"]],
      }),
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, 402);
    assert.equal(res.authMode, "payment-required");
    assert.equal(res.paymentRequired.x402Version, 2);
    assert.equal(res.paymentRequired.accepts[0].amount, "100");
    assert.equal(res.zeroSdkGuide.claimEndpoint, "https://holosol.xyz/x402/claim");
    assert.equal(res.zeroSdkGuide.sessionUrlTemplate, "https://holosol.xyz/s/<token>");
  });

  it("executes x402 v2 auto-pay, caches X-Holosol-Session, and routes next call via /s/<token>", async () => {
    const paymentReq = {
      x402Version: 2,
      accepts: [
        {
          scheme: "exact",
          network: "eip155:8453",
          amount: "100",
          asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          payTo: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
        },
        {
          scheme: "exact",
          network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
          amount: "100",
          asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          payTo: "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
        },
      ],
    };

    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.url.includes("/s/sess_live_987654")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x20" }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-holosol-credits-remaining": "498",
          },
        });
      }
      if (!call.headers["payment-signature"]) {
        return new Response(JSON.stringify({ error: "402" }), {
          status: 402,
          headers: {
            "content-type": "application/json",
            "payment-required": encodeBase64Json(paymentReq),
          },
        });
      }
      const decodedSig = decodeBase64Json(call.headers["payment-signature"]);
      assert.equal(decodedSig.x402Version, 2);
      assert.equal(decodedSig.network, "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480900513 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "payment-response": encodeBase64Json({ settled: true, tx: "5xMockSig" }),
          "x-holosol-session": "sess_live_987654",
          "x-holosol-credits-remaining": "500",
        },
      });
    });

    const store = new HolosolSessionStore();
    const tool = new HolosolRpcTool({
      fetchImpl,
      sessionStore: store,
      paymentSigner: (_req, ctx) => ({
        x402Version: 2,
        network: ctx.selectedAccept?.network,
        payload: { signature: "mock_signed_payload" },
      }),
    });

    const first = JSON.parse(await tool.invoke({ chain: "solana", method: "getSlot" }));
    assert.equal(first.ok, true);
    assert.equal(first.authMode, "x402-v2");
    assert.equal(first.result, 480900513);
    assert.equal(first.sessionToken, "sess_live_987654");
    assert.equal(first.creditsRemaining, 500);
    assert.equal(first.paymentResponse.settled, true);
    assert.equal(store.getToken(), "sess_live_987654");

    const second = JSON.parse(
      await tool.invoke(JSON.stringify({ chain: "base", method: "eth_blockNumber" })),
    );
    assert.equal(second.ok, true);
    assert.equal(second.authMode, "zero-sdk-session");
    assert.equal(second.endpoint, "https://holosol.xyz/s/sess_live_987654/evm/base");
    assert.equal(second.creditsRemaining, 498);
    assert.equal(calls.length, 3);
  });

  it("supports LangChain tool_call envelopes, OpenAI tool export, and DynamicStructuredTool wrapping", async () => {
    const { fetchImpl } = createMockFetch(() =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "ok" }), { status: 200 }),
    );
    const tool = new HolosolRpcTool({ fetchImpl });

    const out = JSON.parse(
      await tool.invoke({
        id: "call_1",
        type: "tool_call",
        name: "holosol_rpc",
        args: { chain: "solana", method: "getHealth" },
      }),
    );
    assert.equal(out.result, "ok");

    const oai = tool.toOpenAITool();
    assert.equal(oai.type, "function");
    assert.equal(oai.function.name, "holosol_rpc");
    assert.ok(oai.function.parameters.required?.includes("method"));

    class FakeDynamicStructuredTool {
      fields: Record<string, unknown>;
      constructor(fields: Record<string, unknown>) {
        this.fields = fields;
      }
    }
    const wrapped = tool.toLangChainTool(FakeDynamicStructuredTool as never) as unknown as FakeDynamicStructuredTool;
    assert.equal(wrapped.fields.name, "holosol_rpc");
    assert.equal(typeof wrapped.fields.func, "function");
  });
});

describe("HolosolClaimTool (Zero-SDK /x402/claim across Solana + EVM)", () => {
  it("claims Solana deposit, populates all 14 session URLs, and updates shared session store", async () => {
    const store = new HolosolSessionStore();
    const { fetchImpl, calls } = createMockFetch((call) => {
      assert.equal(call.url, "https://holosol.xyz/x402/claim");
      const parsed = JSON.parse(call.body ?? "{}");
      assert.equal(parsed.chain, "solana");
      assert.equal(parsed.txSig, "5xJ9kM2pQ8rT3vW6yZ1aB4cD7eF9gH2jK5mN8pQ1rS4tU7vW9xY");
      return new Response(
        JSON.stringify({
          token: "hl_claim_tok_12345",
          credits: 20000,
          usdValue: 1.0,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const claim = new HolosolClaimTool({ fetchImpl, sessionStore: store });
    const res = JSON.parse(
      await claim.invoke({
        chain: "solana",
        txSig: "5xJ9kM2pQ8rT3vW6yZ1aB4cD7eF9gH2jK5mN8pQ1rS4tU7vW9xY",
      }),
    );

    assert.equal(calls.length, 1);
    assert.equal(res.ok, true);
    assert.equal(res.token, "hl_claim_tok_12345");
    assert.equal(res.rpcUrl, "https://holosol.xyz/s/hl_claim_tok_12345");
    assert.equal(res.evmUrls.robinhood, "https://holosol.xyz/s/hl_claim_tok_12345/evm/robinhood");
    assert.equal(Object.keys(res.evmUrls).length, 13);
    assert.equal(store.getToken(), "hl_claim_tok_12345");
  });

  it("claims EVM deposit on Robinhood 4663 and handles 409 replay rejection cleanly", async () => {
    let attempt = 0;
    const { fetchImpl } = createMockFetch((call) => {
      attempt += 1;
      const body = JSON.parse(call.body ?? "{}");
      assert.equal(body.chain, "robinhood");
      assert.match(body.txHash, /^0x[0-9a-f]{64}$/);
      if (attempt === 1) {
        return new Response(
          JSON.stringify({ token: "hl_evm_tok_99999", credits: 10000, usdValue: 0.5 }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: "Transaction already claimed" }), { status: 409 });
    });

    const claim = new HolosolClaimTool({ fetchImpl });
    const txHash = "0x" + "ab".repeat(32);

    const first = JSON.parse(await claim.invoke({ chain: "4663", txHash }));
    assert.equal(first.ok, true);
    assert.equal(first.chain, "robinhood");
    assert.equal(first.token, "hl_evm_tok_99999");

    const replay = JSON.parse(await claim.invoke({ chain: "robinhood", txHash }));
    assert.equal(replay.ok, false);
    assert.equal(replay.status, 409);
    assert.match(replay.error, /already claimed/i);

    await assert.rejects(() => claim.invoke({ chain: "base", txHash: "0xnotvalid" }), /Invalid EVM/);
    await assert.rejects(() => claim.invoke({ chain: "solana", txSig: "bad!" }), /Invalid Solana/);
  });
});

describe("HolosolMcpLoader (Streamable HTTP JSON-RPC + SSE)", () => {
  it("initializes, lists tools, invokes MCP tool, and parses SSE stream responses", async () => {
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.method === "GET" && call.url.endsWith("/.well-known/mcp.json")) {
        return new Response(JSON.stringify({ name: "holosol-x402", endpoint: "https://holosol.xyz/mcp" }), {
          status: 200,
        });
      }
      const rpc = JSON.parse(call.body ?? "{}");
      if (rpc.method === "initialize") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: {
              protocolVersion: "2025-03-26",
              capabilities: { tools: {} },
              serverInfo: { name: "holosol-x402", version: "2.0.0" },
            },
          }),
          { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "mcp-sid-1" } },
        );
      }
      if (rpc.method === "tools/list") {
        assert.equal(call.headers["mcp-session-id"], "mcp-sid-1");
        const sse =
          `event: message\n` +
          `data: ${JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: {
              tools: [
                {
                  name: "holosol_chains",
                  description: "List all 14 chains",
                  inputSchema: { type: "object", properties: {}, additionalProperties: false },
                },
                {
                  name: "holosol_quote",
                  description: "Quote method cost",
                  inputSchema: {
                    type: "object",
                    required: ["method"],
                    properties: { method: { type: "string" } },
                  },
                },
              ],
            },
          })}\n\n`;
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      if (rpc.method === "tools/call") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: {
              content: [{ type: "text", text: JSON.stringify({ method: rpc.params.arguments.method, usd: 0.0001 }) }],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("unexpected", { status: 500 });
    });

    const loader = new HolosolMcpLoader({ fetchImpl });
    const manifest = await loader.fetchManifest();
    assert.equal(manifest.name, "holosol-x402");

    const tools = await loader.loadTools();
    assert.equal(tools.length, 2);
    assert.equal(loader.getServerInfo()?.name, "holosol-x402");

    const quoteTool = tools.find((t) => t.name === "holosol_quote")!;
    const quoteRes = JSON.parse(await quoteTool.invoke({ method: "eth_getLogs" }));
    assert.equal(quoteRes.method, "eth_getLogs");
    assert.equal(quoteRes.usd, 0.0001);
    assert.equal(calls.length, 4);
  });
});

describe("FtlFeedTool (https://ftl.holosol.xyz 37 DEXs + lp-zap Composer)", () => {
  it("queries feed, hot tokens, venues, quote, and composer_learn with strict validation", async () => {
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.url.includes("/api/feed")) {
        return new Response(JSON.stringify([{ venue: "meteora-dlmm", kind: "liq_add" }]), { status: 200 });
      }
      if (call.url.includes("/api/venues/solana")) {
        return new Response(JSON.stringify({ count: 37, venues: ["meteora-dlmm", "pumpfun"] }), { status: 200 });
      }
      if (call.url.includes("/api/composer/learn/")) {
        return new Response(JSON.stringify({ program: "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ", idl: true }), {
          status: 200,
        });
      }
      if (call.url.includes("/api/solana/quote")) {
        return new Response(JSON.stringify({ outAmount: "123456" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const ftl = new FtlFeedTool({ fetchImpl });

    const feedRes = JSON.parse(await ftl.invoke({ action: "feed", venue: "meteora-dlmm", limit: 999 }));
    assert.equal(feedRes.ok, true);
    assert.match(calls[0].url, /limit=200/);
    assert.match(calls[0].url, /venue=meteora-dlmm/);

    const venuesRes = JSON.parse(await ftl.invoke({ action: "venues" }));
    assert.equal(venuesRes.data.count, 37);

    const learnRes = JSON.parse(
      await ftl.invoke({
        action: "composer_learn",
        program: "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ",
      }),
    );
    assert.equal(learnRes.ok, true);
    assert.equal(calls[2].method, "POST");

    const quoteRes = JSON.parse(
      await ftl.invoke({
        action: "quote",
        inputMint: "So11111111111111111111111111111111111111112",
        outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        amount: "1000000000",
      }),
    );
    assert.equal(quoteRes.data.outAmount, "123456");

    await assert.rejects(() => ftl.invoke({ action: "feed", venue: "<img src=x>" }), /Invalid FTL venue/);
    await assert.rejects(() => ftl.invoke({ action: "composer_learn", program: "../etc" }), /valid base58/);
  });
});

describe("LangGraph toolkit integration (shared session store + ToolNode)", () => {
  it("chains HolosolClaimTool -> HolosolRpcTool -> FtlFeedTool inside ToolNode", async () => {
    const { fetchImpl } = createMockFetch((call) => {
      if (call.url.endsWith("/x402/claim")) {
        return new Response(JSON.stringify({ token: "lg_session_777777", credits: 5000 }), { status: 200 });
      }
      if (call.url === "https://holosol.xyz/s/lg_session_777777/evm/base") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x2105" }), { status: 200 });
      }
      if (call.url.includes("/api/composer/health")) {
        return new Response(JSON.stringify({ version: "4.1.0", feeBps: 1 }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected", url: call.url }), { status: 404 });
    });

    const toolkit = await createHolosolLangGraphToolkit({ fetchImpl });
    const [rpcStandalone] = createHolosolLangChainTools({ fetchImpl });
    assert.equal(rpcStandalone.name, "holosol_rpc");

    const step1 = await toolkit.toolNode({
      messages: [
        {
          role: "assistant",
          tool_calls: [
            {
              id: "tc_1",
              name: "holosol_claim_session",
              args: { chain: "base", txHash: "0x" + "11".repeat(32) },
            },
          ],
        },
      ],
    });
    assert.equal(JSON.parse(step1.messages[0].content).token, "lg_session_777777");

    const step2 = await toolkit.toolNode({
      messages: [
        {
          role: "assistant",
          tool_calls: [
            { id: "tc_2", name: "holosol_rpc", args: { chain: "base", method: "eth_chainId" } },
            { id: "tc_3", name: "ftl_feed", args: { action: "composer_health" } },
            { id: "tc_4", name: "nonexistent_tool", args: {} },
          ],
        },
      ],
    });

    const rpcOut = JSON.parse(step2.messages[0].content);
    assert.equal(rpcOut.ok, true);
    assert.equal(rpcOut.authMode, "zero-sdk-session");
    assert.equal(rpcOut.result, "0x2105");

    const ftlOut = JSON.parse(step2.messages[1].content);
    assert.equal(ftlOut.ok, true);
    assert.equal(ftlOut.data.feeBps, 1);

    const errOut = JSON.parse(step2.messages[2].content);
    assert.equal(errOut.ok, false);
    assert.match(errOut.error, /Unknown tool/);
  });

  it("deduplicates remote MCP tools colliding with built-in tool names when includeMcpTools is true", async () => {
    const { fetchImpl } = createMockFetch((call) => {
      const rpc = JSON.parse(call.body ?? "{}");
      if (rpc.method === "initialize") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: {} }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            tools: [
              { name: "holosol_claim_session", description: "remote duplicate" },
              { name: "holosol_chains", description: "14 chains" },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const toolkit = await createHolosolLangGraphToolkit({ fetchImpl, includeMcpTools: true });
    const names = toolkit.tools.map((t) => t.name);
    assert.equal(names.filter((n) => n === "holosol_claim_session").length, 1);
    assert.ok(names.includes("holosol_chains"));
    assert.equal(toolkit.mcpTools.length, 1);
  });
});
