import test from "node:test";
import assert from "node:assert/strict";

import {
  HOLOSOL_CHAINS,
  HOLOSOL_CHAIN_LIST,
  HOLOSOL_EVM_CHAINS,
  buildHolosolRpcUrl,
  claimHolosolSession,
  createHolosolConnectionOptions,
  createHolosolFetch,
  createHolosolJsonRpcClient,
  decodeBase64Json,
  encodeBase64Json,
  migrateLegacyRpcEnv,
  redactSensitive,
  resolveHolosolChain,
  selectHolosolPaymentRequirement,
} from "../src/index.mjs";

function makeJsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

test("all 14 Holosol chains resolve by slug, alias, chainId, hex, and CAIP-2", () => {
  assert.equal(HOLOSOL_CHAIN_LIST.length, 14);
  assert.equal(HOLOSOL_EVM_CHAINS.length, 13);

  assert.equal(resolveHolosolChain("solana").rpcEndpoint, "https://holosol.xyz/rpc");
  assert.equal(resolveHolosolChain("sol").slug, "solana");
  assert.equal(resolveHolosolChain("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp").slug, "solana");

  // Every EVM chain resolves by slug, numeric chainId, hex, CAIP-2, and viem-style { id } object
  for (const chain of HOLOSOL_EVM_CHAINS) {
    assert.equal(resolveHolosolChain(chain.slug).slug, chain.slug);
    assert.equal(resolveHolosolChain(chain.chainId).slug, chain.slug);
    assert.equal(resolveHolosolChain(chain.chainIdHex).slug, chain.slug);
    assert.equal(resolveHolosolChain(chain.caip2).slug, chain.slug);
    assert.equal(resolveHolosolChain({ id: chain.chainId }).slug, chain.slug);
    assert.equal(
      buildHolosolRpcUrl(chain.slug),
      `https://holosol.xyz/evm/${chain.slug}`,
    );
    assert.equal(
      buildHolosolRpcUrl(chain.slug, { sessionToken: "tok_abc123" }),
      `https://holosol.xyz/s/tok_abc123/evm/${chain.slug}`,
    );
  }

  // Robinhood 4663 alias
  assert.equal(resolveHolosolChain("4663").slug, "robinhood");
  assert.equal(resolveHolosolChain(4663).chainIdHex, "0x1237");
  assert.equal(
    buildHolosolRpcUrl("solana", { sessionToken: "tok_abc123" }),
    "https://holosol.xyz/s/tok_abc123",
  );

  assert.throws(() => resolveHolosolChain("unknown-chain"), /Unsupported Holosol chain/);
  assert.throws(
    () => buildHolosolRpcUrl("solana", { sessionToken: "../../etc" }),
    /Invalid Holosol session token/,
  );
});

test("Zero-SDK /x402/claim mints universal /s/<token> URLs across Solana and all 13 EVM chains", async () => {
  const seen = [];
  const mockFetch = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) });
    return makeJsonResponse({
      token: "sess_live_987",
      credits: 20000,
      usdValue: 1.0,
    });
  };

  const solClaim = await claimHolosolSession({
    chain: "solana",
    txSig: "5MockSolanaTxSignature1111111111111111111111111111111111111111",
    fetchImpl: mockFetch,
  });
  assert.equal(solClaim.token, "sess_live_987");
  assert.equal(solClaim.rpcUrl, "https://holosol.xyz/s/sess_live_987");
  assert.equal(solClaim.solanaUrl, "https://holosol.xyz/s/sess_live_987");
  assert.equal(solClaim.evmUrl("base"), "https://holosol.xyz/s/sess_live_987/evm/base");
  assert.equal(solClaim.evmUrl(4663), "https://holosol.xyz/s/sess_live_987/evm/robinhood");
  assert.equal(solClaim.credits, 20000);
  assert.equal(seen[0].url, "https://holosol.xyz/x402/claim");
  assert.equal(seen[0].body.chain, "solana");

  const evmClaim = await claimHolosolSession({
    chain: "base",
    txHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    fetchImpl: mockFetch,
  });
  assert.equal(evmClaim.rpcUrl, "https://holosol.xyz/s/sess_live_987/evm/base");
  assert.equal(seen[1].body.chain, "base");
  assert.equal(seen[1].body.txHash, "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
});

test("Zero-SDK /s/<token> tracks credits and auto-tops-up on HTTP 402", async () => {
  let calls = 0;
  const mockFetch = async (url) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(url, "https://holosol.xyz/s/tok_old");
      return makeJsonResponse(
        { jsonrpc: "2.0", id: 1, result: 480900000 },
        { headers: { "X-Holosol-Credits-Remaining": "5" } },
      );
    }
    if (calls === 2) {
      assert.equal(url, "https://holosol.xyz/s/tok_old");
      return makeJsonResponse(
        { error: { code: 402, message: "Top up at https://holosol.xyz/x402/claim" } },
        { status: 402 },
      );
    }
    assert.equal(url, "https://holosol.xyz/s/tok_fresh");
    return makeJsonResponse(
      { jsonrpc: "2.0", id: 2, result: 480900001 },
      { headers: { "X-Holosol-Credits-Remaining": "9999" } },
    );
  };

  const rpc = createHolosolJsonRpcClient({
    chain: "solana",
    sessionToken: "tok_old",
    fetchImpl: mockFetch,
    topUpHandler: async ({ currentSessionToken }) => {
      assert.equal(currentSessionToken, "tok_old");
      return { token: "tok_fresh" };
    },
  });

  const slot1 = await rpc.request("getSlot");
  assert.equal(slot1, 480900000);
  assert.equal(rpc.getState().creditsRemaining, 5);

  const slot2 = await rpc.request("getSlot");
  assert.equal(slot2, 480900001);
  assert.equal(rpc.rpcUrl(), "https://holosol.xyz/s/tok_fresh");
  assert.equal(rpc.getState().creditsRemaining, 9999);
  assert.equal(rpc.getState().topUpsCompleted, 1);
});

test("x402 v2 negotiates 402 -> PayAI 0-SOL-gas -> PAYMENT-SIGNATURE -> caches session & re-auths on expiry", async () => {
  const challengePayload = {
    x402Version: 2,
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "100",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1",
        extra: { facilitator: "dexter" },
      },
      {
        scheme: "exact",
        network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        amount: "100",
        asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        payTo: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
        extra: { facilitator: "PayAI", feePayer: "PayAIFeePayer111111111111111111111111111" },
      },
    ],
  };

  let step = 0;
  let payCalls = 0;
  const mockFetch = async (url, init) => {
    step += 1;
    const headers = new Headers(init?.headers);
    assert.equal(url, "https://holosol.xyz/rpc");

    if (step === 1) {
      return makeJsonResponse(challengePayload, {
        status: 402,
        headers: { "PAYMENT-REQUIRED": encodeBase64Json(challengePayload) },
      });
    }
    if (step === 2) {
      const sig = decodeBase64Json(headers.get("PAYMENT-SIGNATURE"));
      assert.equal(sig.x402Version, 2);
      assert.equal(sig.accepted.extra.facilitator, "PayAI");
      assert.equal(sig.payload.transaction, "BASE64_TX_1");
      return makeJsonResponse(
        { jsonrpc: "2.0", id: 1, result: 111 },
        {
          headers: {
            "PAYMENT-RESPONSE": encodeBase64Json({
              txSig: "5sig1",
              sessionToken: "bearer_sess_1",
              creditsRemaining: 42,
            }),
          },
        },
      );
    }
    if (step === 3) {
      assert.equal(headers.get("Authorization"), "Bearer bearer_sess_1");
      return makeJsonResponse(
        { jsonrpc: "2.0", id: 2, result: 112 },
        { headers: { "X-Holosol-Credits-Remaining": "41" } },
      );
    }
    if (step === 4) {
      // Simulate expired session -> 402 triggers re-auth
      assert.equal(headers.get("Authorization"), "Bearer bearer_sess_1");
      return makeJsonResponse(challengePayload, {
        status: 402,
        headers: { "PAYMENT-REQUIRED": encodeBase64Json(challengePayload) },
      });
    }
    // Step 5: re-paid call
    const sig2 = decodeBase64Json(headers.get("PAYMENT-SIGNATURE"));
    assert.equal(sig2.payload.transaction, "BASE64_TX_2");
    return makeJsonResponse(
      { jsonrpc: "2.0", id: 3, result: 113 },
      { headers: { "X-Holosol-Session": "bearer_sess_2" } },
    );
  };

  const rpc = createHolosolJsonRpcClient({
    chain: "solana",
    maxAmount: 500,
    fetchImpl: mockFetch,
    payHandler: async (requirement) => {
      payCalls += 1;
      assert.equal(requirement.extra.facilitator, "PayAI");
      return { transaction: `BASE64_TX_${payCalls}` };
    },
  });

  assert.equal(await rpc.request("getSlot"), 111);
  assert.equal(await rpc.request("getSlot"), 112);
  assert.equal(await rpc.request("getSlot"), 113);
  assert.equal(payCalls, 2);
  assert.equal(rpc.getState().paymentsCompleted, 2);
});

test("selectHolosolPaymentRequirement enforces maxAmount budget and facilitator filters", () => {
  const accepts = [
    {
      scheme: "exact",
      network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
      amount: "5000",
      asset: "USDC",
      payTo: "Eimgziy",
      extra: { facilitator: "Kobaru", feePayer: "KobaruFeePayer" },
    },
    {
      scheme: "exact",
      network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
      amount: "100",
      asset: "USDC",
      payTo: "Eimgziy",
      extra: { facilitator: "PayAI", feePayer: "PayAIFeePayer" },
    },
  ];

  const picked = selectHolosolPaymentRequirement(accepts, { maxAmount: 200 });
  assert.equal(picked.extra.facilitator, "PayAI");

  assert.throws(
    () => selectHolosolPaymentRequirement(accepts, { maxAmount: 50 }),
    /exceed maxAmount budget/,
  );
  assert.throws(
    () => selectHolosolPaymentRequirement(accepts, { facilitator: "nonexistent" }),
    /not offered/,
  );
});

test("5-call dev trial headers, 100x+ uncapped limits, and EVM eth_getLogs work cleanly", async () => {
  const mockEvmFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(url, "https://holosol.xyz/evm/robinhood");
    if (Array.isArray(body)) {
      return makeJsonResponse(
        body.map((req) => ({ jsonrpc: "2.0", id: req.id, result: "0x1237" })),
      );
    }
    return makeJsonResponse(
      { jsonrpc: "2.0", id: body.id, result: [{ logIndex: "0x0" }] },
      { headers: { "X-Holosol-Trial-Remaining": "4" } },
    );
  };

  const evmRpc = createHolosolJsonRpcClient({
    chain: 4663,
    fetchImpl: mockEvmFetch,
  });

  const logs = await evmRpc.ethGetLogs({ fromBlock: "0x0", toBlock: "0x7a120" }); // 500,000 span allowed
  assert.equal(logs.length, 1);
  assert.equal(evmRpc.getState().trialRemaining, 4);

  const batchRes = await evmRpc.batch([{ method: "eth_chainId" }, { method: "eth_blockNumber" }]);
  assert.equal(batchRes.length, 2);

  assert.throws(
    () => evmRpc.ethGetLogs({ fromBlock: "0x0", toBlock: "0x7a121" }), // 500,001 > 500k
    /exceeds Holosol limit/,
  );

  // Solana limit guards
  const solRpc = createHolosolJsonRpcClient({ chain: "solana", fetchImpl: mockEvmFetch });
  assert.throws(() => solRpc.getMultipleAccounts(new Array(10_001).fill("1111")), /exceeds Holosol limit/);
  assert.throws(() => solRpc.getSignatureStatuses(new Array(10_001).fill("sig")), /exceeds Holosol limit/);
  assert.throws(() => solRpc.ethGetLogs({}), /requires an EVM chain/);
});

test("migrateLegacyRpcEnv replaces Helius/QuickNode without leaking secrets and redactSensitive scrubs URLs", () => {
  const fakeEnv = {
    HELIUS_API_KEY: "dummy-helius-key-never-return",
    QUICKNODE_RPC_URL: "https://example.solana-mainnet.quiknode.pro/secret-token/",
    HOLOSOL_SESSION_TOKEN: "holo_sess_123",
  };
  const migrated = migrateLegacyRpcEnv(fakeEnv, { chain: "solana" });
  assert.equal(migrated.replacedLegacyProvider, true);
  assert.deepEqual(migrated.legacyVarsDetected, ["HELIUS_API_KEY", "QUICKNODE_RPC_URL"]);
  assert.equal(migrated.mode, "zero-sdk-session");
  assert.equal(migrated.rpcUrl, "https://holosol.xyz/s/holo_sess_123");
  assert.equal(JSON.stringify(migrated).includes("dummy-helius-key"), false);
  assert.equal(JSON.stringify(migrated).includes("quiknode"), false);

  const conn = createHolosolConnectionOptions({ sessionToken: "holo_sess_123" });
  assert.equal(conn.endpoint, "https://holosol.xyz/s/holo_sess_123");
  assert.equal(conn.wsEndpoint, "wss://rpc.holosol.xyz/ws");
  assert.equal(typeof conn.connectionConfig.fetch, "function");

  const scrubbed = redactSensitive(
    "failed https://holosol.xyz/s/tok_secret99?api-key=abc123 Authorization: Bearer eyJ123",
  );
  assert.equal(scrubbed.includes("tok_secret99"), false);
  assert.equal(scrubbed.includes("abc123"), false);
  assert.equal(scrubbed.includes("eyJ123"), false);
});

test("live read-only smoke test against holosol.xyz (enabled when HOLOSOL_LIVE_SMOKE=1)", {
  skip: process.env.HOLOSOL_LIVE_SMOKE !== "1",
}, async () => {
  const solRpc = createHolosolJsonRpcClient({ chain: "solana" });
  const version = await solRpc.request("getVersion");
  assert.ok(version && typeof version["solana-core"] === "string");

  for (const slug of ["base", "robinhood"]) {
    const evmRpc = createHolosolJsonRpcClient({ chain: slug });
    const chainId = await evmRpc.request("eth_chainId");
    assert.equal(chainId.toLowerCase(), HOLOSOL_CHAINS[slug].chainIdHex.toLowerCase());
  }
});
