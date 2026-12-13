import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL_HOLOSOL_TOOL_NAMES,
  buildAllSessionUrls,
  decodePaymentRequired,
  decodePaymentResponse,
  encodePaymentSignature,
  estimateEthGetLogsCredits,
  estimateGmaCredits,
  extractSessionToken,
  getRpcUrl,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_CHAINS,
  HOLOSOL_EVM_CHAIN_SLUGS,
  HolosolClient,
  holosolOpenAIAgentsTools,
  holosolTools,
  holosolVercelTools,
  LP_ZAP_V4_PROGRAM_ID,
  MAX_ETH_GET_LOGS_SPAN,
  MAX_GMA_PUBKEYS,
  resolveChain,
  selectPaymentOption,
  toOpenAIAgentsTools,
  VERCEL_AI_SCHEMA_SYMBOL,
  type X402PaymentRequired,
} from "../src/index.ts";

function makeSampleChallenge(url = "https://holosol.xyz/rpc"): X402PaymentRequired {
  return {
    x402Version: 2,
    error: "PAYMENT-SIGNATURE header or funded session token required",
    resource: {
      url,
      serviceName: "Holosol x402 SuperRPC",
      description: "Solana/EVM JSON-RPC (getSlot; 2 cr = $0.000100)",
      mimeType: "application/json",
    },
    accepts: [
      {
        scheme: "batch-settlement",
        network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        amount: "100",
        asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        payTo: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
        extra: { facilitator: "holosol-native", symbol: "USDC", decimals: 6 },
      },
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "100",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
        extra: { facilitator: "https://facilitator.payai.network", symbol: "USDC", decimals: 6 },
      },
      {
        scheme: "exact",
        network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        amount: "100",
        asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        payTo: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
        extra: {
          feePayer: "DGPxUsg8CXEAaniz7Qo5jXJpn5oGGBtWKQGcF2Z9XjKi",
          facilitator: "https://facilitator.kobaru.io",
          symbol: "USDC",
          decimals: 6,
        },
      },
    ],
    extensions: {
      bazaar: {
        info: {
          input: { type: "http", method: "POST", bodyType: "json" },
          output: { type: "json" },
        },
      },
      dynamicPricing: {
        liveUsdPerCredit: 0.00005,
        creditsRequired: 2,
        feePerCallUsd: 0.0001,
      },
    },
  };
}

function encodeB64(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}

test("14-chain catalog: resolves all 14 chains, aliases, CAIP-2 IDs, and x402 vs /s/<token> URLs", () => {
  assert.equal(HOLOSOL_CHAINS.length, 14);
  assert.equal(HOLOSOL_CHAIN_SLUGS.length, 14);
  assert.equal(HOLOSOL_EVM_CHAIN_SLUGS.length, 13);

  assert.equal(resolveChain("sol").slug, "solana");
  assert.equal(resolveChain("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp").slug, "solana");
  assert.equal(resolveChain("eth").slug, "ethereum");
  assert.equal(resolveChain(8453).slug, "base");
  assert.equal(resolveChain("4663").slug, "robinhood");
  assert.equal(resolveChain("0x1237").slug, "robinhood");
  assert.equal(resolveChain("eip155:999").slug, "hyperevm");
  assert.equal(resolveChain("eip155:99901").slug, "elysium");

  assert.throws(() => resolveChain("unknown-chain"), /Unsupported Holosol chain/);

  assert.equal(getRpcUrl("solana"), "https://holosol.xyz/rpc");
  assert.equal(getRpcUrl("robinhood"), "https://holosol.xyz/evm/robinhood");
  assert.equal(getRpcUrl("4663"), "https://holosol.xyz/evm/robinhood");

  const token = "tok_live_abc123";
  assert.equal(getRpcUrl("solana", { sessionToken: token }), "https://holosol.xyz/s/tok_live_abc123");
  assert.equal(
    getRpcUrl("base", { sessionToken: `https://holosol.xyz/s/${token}` }),
    "https://holosol.xyz/s/tok_live_abc123/evm/base",
  );
  assert.equal(
    extractSessionToken("https://holosol.xyz/s/tok_999/evm/arbitrum"),
    "tok_999",
  );

  const allUrls = buildAllSessionUrls(token);
  assert.equal(Object.keys(allUrls).length, 14);
  assert.equal(allUrls.solana, "https://holosol.xyz/s/tok_live_abc123");
  for (const evmSlug of HOLOSOL_EVM_CHAIN_SLUGS) {
    assert.equal(allUrls[evmSlug], `https://holosol.xyz/s/tok_live_abc123/evm/${evmSlug}`);
  }
});

test("x402 v2 codec: decodes PAYMENT-REQUIRED, picks best option, echoes Bazaar in PAYMENT-SIGNATURE, decodes PAYMENT-RESPONSE", () => {
  const challenge = makeSampleChallenge();
  const header = encodeB64(challenge);

  const decoded = decodePaymentRequired(header);
  assert.equal(decoded.x402Version, 2);
  assert.equal(decoded.accepts.length, 3);
  assert.equal(decoded.extensions?.dynamicPricing?.creditsRequired, 2);

  const selectedDefault = selectPaymentOption(decoded.accepts);
  assert.equal(selectedDefault.scheme, "exact");
  assert.equal(selectedDefault.network, "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");

  const selectedBase = selectPaymentOption(decoded.accepts, {
    preferredNetworks: ["eip155:8453"],
  });
  assert.equal(selectedBase.network, "eip155:8453");

  const sigHeader = encodePaymentSignature(
    {
      x402Version: 2,
      accepted: selectedDefault,
      payload: { transaction: "AQIDBA==" },
    },
    decoded,
  );
  const parsedSig = JSON.parse(Buffer.from(sigHeader, "base64").toString("utf8"));
  assert.equal(parsedSig.x402Version, 2);
  assert.equal(parsedSig.payload.transaction, "AQIDBA==");
  assert.deepEqual(parsedSig.extensions.bazaar, challenge.extensions?.bazaar);

  const resp = decodePaymentResponse(
    encodeB64({
      success: true,
      transaction: "5mockTxSig",
      creditsCharged: 2,
      sessionToken: "sess_reusable_01",
    }),
  );
  assert.equal(resp.success, true);
  assert.equal(resp.transaction, "5mockTxSig");
  assert.equal(resp.creditsCharged, 2);
  assert.equal(resp.sessionToken, "sess_reusable_01");
});

test("x402 v2 auto-payment round-trip: 402 -> sign -> retry -> 200 and session auto-caching", async () => {
  const seenRequests: Array<{ url: string; paymentSig: string | null; method: string }> = [];
  const challenge = makeSampleChallenge();

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const paymentSig = headers.get("payment-signature");
    const body = JSON.parse(String(init?.body ?? "{}")) as { method?: string };
    seenRequests.push({ url, paymentSig, method: body.method ?? "" });

    if (url.includes("/s/sess_auto_cached")) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, result: 480900999 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-holosol-credits-charged": "2",
          "x-holosol-credits-remaining": "998",
        },
      });
    }

    if (!paymentSig) {
      return new Response(JSON.stringify(challenge), {
        status: 402,
        headers: {
          "content-type": "application/json",
          "payment-required": encodeB64(challenge),
          "x-holosol-credits-required": "2",
          "x-holosol-fee-usd": "0.0001",
        },
      });
    }

    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480900500 }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "x-holosol-credits-charged": "2",
        "payment-response": encodeB64({
          success: true,
          transaction: "tx_settled_1",
          creditsCharged: 2,
          sessionToken: "sess_auto_cached",
        }),
      },
    });
  };

  let signCount = 0;
  const client = new HolosolClient({
    fetch: mockFetch,
    signer: async (_challenge, selected) => {
      signCount++;
      return {
        x402Version: 2,
        accepted: selected,
        payload: { transaction: "SIGNED_V0_TX_BASE64" },
      };
    },
  });

  const first = await client.rpcCall({ chain: "solana", method: "getSlot" });
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.authMode, "x402-v2");
    assert.equal(first.result, 480900500);
    assert.equal(first.meta.creditsCharged, 2);
    assert.equal(first.meta.paymentResponse?.transaction, "tx_settled_1");
  }
  assert.equal(signCount, 1);
  assert.equal(client.getSessionToken(), "sess_auto_cached");

  // Second call automatically uses cached Zero-SDK plain session URL /s/<token>
  const second = await client.rpcCall({ chain: "solana", method: "getSlot" });
  assert.equal(second.ok, true);
  if (second.ok) {
    assert.equal(second.authMode, "zero-sdk-session");
    assert.equal(second.endpoint, "https://holosol.xyz/s/sess_auto_cached");
    assert.equal(second.result, 480900999);
    assert.equal(second.meta.creditsRemaining, 998);
  }
  assert.equal(signCount, 1);
  assert.equal(seenRequests.length, 3);
  assert.equal(seenRequests[0]!.paymentSig, null);
  assert.ok(seenRequests[1]!.paymentSig);
  assert.equal(seenRequests[2]!.url, "https://holosol.xyz/s/sess_auto_cached");
});

test("402 without signer returns structured quote + Zero-SDK /x402/claim instructions", async () => {
  const challenge = makeSampleChallenge("https://holosol.xyz/evm/base");
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify(challenge), {
      status: 402,
      headers: {
        "content-type": "application/json",
        "payment-required": encodeB64(challenge),
        "x-holosol-credits-required": "2",
        "x-holosol-fee-usd": "0.0001",
      },
    });

  const tools = holosolTools({ fetch: mockFetch });
  const res = (await tools.holosol_rpc!.execute({
    chain: "base",
    method: "eth_blockNumber",
  })) as {
    ok: boolean;
    status: number;
    paymentRequired: boolean;
    zeroSdkInstructions: { claimEndpoint: string; evmSessionUrlTemplate: string };
    challenge: X402PaymentRequired;
  };

  assert.equal(res.ok, false);
  assert.equal(res.status, 402);
  assert.equal(res.paymentRequired, true);
  assert.equal(res.challenge.accepts.length, 3);
  assert.equal(res.zeroSdkInstructions.claimEndpoint, "https://holosol.xyz/x402/claim");
  assert.equal(
    res.zeroSdkInstructions.evmSessionUrlTemplate,
    "https://holosol.xyz/s/<token>/evm/<chain>",
  );
});

test("Zero-SDK /x402/claim -> /s/<token> activates session across all 14 chains and handles replay errors", async () => {
  const claimedSigs = new Set<string>();
  const calledUrls: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    calledUrls.push(url);

    if (url === "https://holosol.xyz/x402/claim") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { chain?: string; txSig?: string };
      if (!body.txSig) {
        return new Response(JSON.stringify({ error: "txSig required" }), { status: 400 });
      }
      if (claimedSigs.has(body.txSig)) {
        return new Response(JSON.stringify({ error: "txSig already claimed" }), { status: 409 });
      }
      claimedSigs.add(body.txSig);
      return new Response(
        JSON.stringify({
          token: "s_plain_42",
          rpcUrl: "https://holosol.xyz/s/s_plain_42",
          credits: 20000,
          usdValue: 1.0,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1237" }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "x-holosol-credits-remaining": "19998",
      },
    });
  };

  const tools = holosolTools({ fetch: mockFetch });
  const claim = (await tools.holosol_claim_session!.execute({
    chain: "solana",
    txSig: "5mockDepositSignatureXYZ",
  })) as {
    ok: boolean;
    sessionToken: string;
    solanaRpcUrl: string;
    urlsByChain: Record<string, string>;
    credits: number;
  };

  assert.equal(claim.ok, true);
  assert.equal(claim.sessionToken, "s_plain_42");
  assert.equal(claim.solanaRpcUrl, "https://holosol.xyz/s/s_plain_42");
  assert.equal(claim.urlsByChain.robinhood, "https://holosol.xyz/s/s_plain_42/evm/robinhood");
  assert.equal(claim.credits, 20000);

  // Subsequent RPC call on any of the 14 chains uses the claimed plain session URL
  const rhCall = (await tools.holosol_rpc!.execute({
    chain: "robinhood",
    method: "eth_chainId",
  })) as { ok: boolean; endpoint: string; authMode: string; result: string };
  assert.equal(rhCall.ok, true);
  assert.equal(rhCall.authMode, "zero-sdk-session");
  assert.equal(rhCall.endpoint, "https://holosol.xyz/s/s_plain_42/evm/robinhood");
  assert.equal(rhCall.result, "0x1237");

  // Replay of same txSig surfaces clear error
  await assert.rejects(
    () =>
      tools.holosol_claim_session!.execute({
        chain: "solana",
        txSig: "5mockDepositSignatureXYZ",
      }),
    /409.*already claimed/,
  );

  assert.equal(calledUrls[0], "https://holosol.xyz/x402/claim");
  assert.equal(calledUrls[1], "https://holosol.xyz/s/s_plain_42/evm/robinhood");
});

test("10k gMA (holosol_get_multiple_accounts): supports 10,000 keys, computes exact credits, rejects >10,000", async () => {
  assert.equal(MAX_GMA_PUBKEYS, 10_000);
  assert.equal(estimateGmaCredits(1), 2);
  assert.equal(estimateGmaCredits(100), 11);
  assert.equal(estimateGmaCredits(10_000), 1001);

  let capturedMethod = "";
  let capturedKeyCount = 0;
  let capturedConfig: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      method: string;
      params: [string[], Record<string, unknown>];
    };
    capturedMethod = body.method;
    capturedKeyCount = body.params[0].length;
    capturedConfig = body.params[1];
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          context: { slot: 480900515 },
          value: body.params[0].map((k) => ({ lamports: 1000, key: k })),
        },
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-holosol-auto-chunks": "100",
          "x-holosol-credits-charged": "1001",
        },
      },
    );
  };

  const tools = holosolTools({ fetch: mockFetch, sessionToken: "sess_gma" });
  const keys = Array.from({ length: 10_000 }, (_, i) => `11111111111111111111111111111${String(i).padStart(5, "0")}`);

  const res = (await tools.holosol_get_multiple_accounts!.execute({
    pubkeys: keys,
    encoding: "jsonParsed",
    commitment: "confirmed",
  })) as {
    ok: boolean;
    pubkeyCount: number;
    estimatedCredits: number;
    meta: { autoChunks?: number };
    result: { value: Array<{ key: string }> };
  };

  assert.equal(res.ok, true);
  assert.equal(capturedMethod, "getMultipleAccounts");
  assert.equal(capturedKeyCount, 10_000);
  assert.equal(capturedConfig.encoding, "jsonParsed");
  assert.equal(capturedConfig.commitment, "confirmed");
  assert.equal(res.pubkeyCount, 10_000);
  assert.equal(res.estimatedCredits, 1001);
  assert.equal(res.meta.autoChunks, 100);
  assert.equal(res.result.value[0]!.key, keys[0]);
  assert.equal(res.result.value[9999]!.key, keys[9999]);

  // Reject 0 keys and 10,001 keys
  await assert.rejects(
    () => tools.holosol_get_multiple_accounts!.execute({ pubkeys: [] }),
    /at least 1/,
  );
  await assert.rejects(
    () =>
      tools.holosol_get_multiple_accounts!.execute({
        pubkeys: [...keys, "extra"],
      }),
    /at most 10000/,
  );
});

test("500k eth_getLogs (holosol_eth_get_logs): handles 500,000-block span across all 13 EVM chains and validates bounds", async () => {
  assert.equal(MAX_ETH_GET_LOGS_SPAN, 500_000);
  assert.equal(estimateEthGetLogsCredits(5_000), 3);
  assert.equal(estimateEthGetLogsCredits(500_000), 300);

  let capturedUrl = "";
  let capturedFilter: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      method: string;
      params: [Record<string, unknown>];
    };
    assert.equal(body.method, "eth_getLogs");
    capturedFilter = body.params[0];
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: [{ blockNumber: "0xf4240", logIndex: "0x0" }],
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-holosol-auto-chunks": "100",
        },
      },
    );
  };

  const tools = holosolTools({ fetch: mockFetch, sessionToken: "sess_evm" });
  const res = (await tools.holosol_eth_get_logs!.execute({
    chain: "base",
    fromBlock: 1_000_000,
    toBlock: 1_499_999,
    address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"],
  })) as {
    ok: boolean;
    fromBlockHex: string;
    toBlockHex: string;
    blockSpan: number;
    estimatedCredits: number;
    result: unknown[];
  };

  assert.equal(res.ok, true);
  assert.equal(capturedUrl, "https://holosol.xyz/s/sess_evm/evm/base");
  assert.equal(capturedFilter.fromBlock, "0xf4240");
  assert.equal(capturedFilter.toBlock, "0x16e35f");
  assert.equal(res.fromBlockHex, "0xf4240");
  assert.equal(res.toBlockHex, "0x16e35f");
  assert.equal(res.blockSpan, 500_000);
  assert.equal(res.estimatedCredits, 300);
  assert.equal(res.result.length, 1);

  // Reject >500,000 span, reversed range, and Solana chain
  await assert.rejects(
    () =>
      tools.holosol_eth_get_logs!.execute({
        chain: "ethereum",
        fromBlock: 1_000_000,
        toBlock: 1_500_000, // 500,001 blocks inclusive
      }),
    /exceeds Holosol 500k eth_getLogs limit/,
  );

  await assert.rejects(
    () =>
      tools.holosol_eth_get_logs!.execute({
        chain: "arbitrum",
        fromBlock: 200,
        toBlock: 100,
      }),
    /cannot be greater than toBlock/,
  );

  await assert.rejects(
    () =>
      tools.holosol_eth_get_logs!.execute({
        chain: "solana",
        fromBlock: 1,
        toBlock: 10,
      }),
    /only supported on EVM chains/,
  );
});

test("FTL 37-DEX tool (holosol_ftl_feed): supports feed, venues, status, leaderboard, and composer_health", async () => {
  const seenUrls: string[] = [];

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);

    if (url.includes("/api/feed")) {
      return new Response(
        JSON.stringify([
          { id: "ev1", venue: "meteora-dlmm", kind: "liq_add", quoteUi: 4.2 },
          { id: "ev2", venue: "meteora-dlmm", kind: "liq_remove", quoteUi: 1.1 },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/venues/solana")) {
      return new Response(
        JSON.stringify({ count: 37, venues: [{ venue: "orca", program: "whirLb..." }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/status")) {
      return new Response(JSON.stringify({ lanes: [{ lane: "geyser-primary", filterPrograms: 37 }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/leaderboard/wallets")) {
      return new Response(JSON.stringify({ wallets: [{ wallet: "abc", events: 99 }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/composer/health")) {
      return new Response(
        JSON.stringify({ ok: true, programId: LP_ZAP_V4_PROGRAM_ID, feeBps: 1 }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };

  const tools = holosolTools({ fetch: mockFetch });

  const feed = (await tools.holosol_ftl_feed!.execute({
    mode: "feed",
    venue: "meteora-dlmm",
    limit: 10,
  })) as { count: number; venue: string; events: unknown[] };
  assert.equal(feed.count, 2);
  assert.equal(feed.venue, "meteora-dlmm");

  const venues = (await tools.holosol_ftl_feed!.execute({ mode: "venues" })) as { count: number };
  assert.equal(venues.count, 37);

  const status = (await tools.holosol_ftl_feed!.execute({ mode: "status" })) as {
    lanes: Array<{ filterPrograms: number }>;
  };
  assert.equal(status.lanes[0]!.filterPrograms, 37);

  const lb = (await tools.holosol_ftl_feed!.execute({ mode: "leaderboard" })) as {
    wallets: unknown[];
  };
  assert.equal(lb.wallets.length, 1);

  const composer = (await tools.holosol_ftl_feed!.execute({ mode: "composer_health" })) as {
    ok: boolean;
    lpZapProgramId: string;
    feeBps: number;
  };
  assert.equal(composer.ok, true);
  assert.equal(composer.lpZapProgramId, LP_ZAP_V4_PROGRAM_ID);
  assert.equal(composer.feeBps, 1);

  assert.equal(
    seenUrls[0],
    "https://ftl.holosol.xyz/api/feed?chain=solana&limit=10&venue=meteora-dlmm",
  );
  assert.equal(seenUrls[1], "https://ftl.holosol.xyz/api/venues/solana");
  assert.equal(seenUrls[2], "https://ftl.holosol.xyz/api/status");
  assert.equal(seenUrls[3], "https://ftl.holosol.xyz/api/leaderboard/wallets?chain=solana");
  assert.equal(seenUrls[4], "https://ftl.holosol.xyz/api/composer/health");
});

test("Vercel AI SDK & OpenAI Agents SDK contracts: schema symbols, filtering, and FunctionTool invoke()", async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { "solana-core": "5.0.0" } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  const vercelTools = holosolVercelTools({ fetch: mockFetch });
  assert.deepEqual(Object.keys(vercelTools).sort(), [...ALL_HOLOSOL_TOOL_NAMES].sort());

  for (const tool of Object.values(vercelTools)) {
    assert.ok(tool);
    assert.equal(typeof tool.description, "string");
    assert.equal(tool.inputSchema[VERCEL_AI_SCHEMA_SYMBOL], true);
    assert.strictEqual(tool.parameters, tool.inputSchema);
    assert.equal(tool.inputSchema.jsonSchema.type, "object");
    assert.equal(tool.inputSchema.jsonSchema.additionalProperties, false);
    assert.equal(typeof tool.inputSchema.validate, "function");
    assert.equal(typeof tool.execute, "function");
  }

  // Filtering works
  const subset = holosolTools({
    fetch: mockFetch,
    include: ["holosol_rpc", "holosol_ftl_feed"],
  });
  assert.deepEqual(Object.keys(subset), ["holosol_rpc", "holosol_ftl_feed"]);

  const excluded = holosolTools({
    fetch: mockFetch,
    exclude: ["holosol_claim_session"],
  });
  assert.equal(excluded.holosol_claim_session, undefined);
  assert.equal(Object.keys(excluded).length, 5);

  // OpenAI Agents SDK target & converter parity
  const oaDirect = holosolTools({ fetch: mockFetch, target: "openai-agents" });
  const oaHelper = holosolOpenAIAgentsTools({ fetch: mockFetch });
  const oaConverted = toOpenAIAgentsTools(vercelTools);

  assert.equal(oaDirect.length, 6);
  assert.equal(oaHelper.length, 6);
  assert.equal(oaConverted.length, 6);

  const rpcTool = oaDirect.find((t) => t.name === "holosol_rpc");
  assert.ok(rpcTool);
  assert.equal(rpcTool.type, "function");
  assert.equal(rpcTool.strict, false);
  assert.equal(await rpcTool.needsApproval(), false);
  assert.equal(await rpcTool.isEnabled(), true);

  const outJson = await rpcTool.invoke(
    {},
    JSON.stringify({ chain: "solana", method: "getVersion" }),
  );
  const out = JSON.parse(outJson) as { ok: boolean; result: { "solana-core": string } };
  assert.equal(out.ok, true);
  assert.equal(out.result["solana-core"], "5.0.0");

  // Invalid JSON string raises clean error
  await assert.rejects(() => rpcTool.invoke({}, "{bad json"), /Invalid JSON arguments/);

  // Chains tool with no live pricing call works offline
  const chainsTool = oaDirect.find((t) => t.name === "holosol_chains_and_pricing");
  assert.ok(chainsTool);
  const chainsOut = JSON.parse(await chainsTool.invoke({}, "{}")) as { count: number };
  assert.equal(chainsOut.count, 14);
});
