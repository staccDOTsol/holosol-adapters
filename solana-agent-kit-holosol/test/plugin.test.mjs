import assert from "node:assert/strict";
import test from "node:test";

import HolosolPlugin, {
  FTL_LP_ZAP_FEE_BPS,
  FTL_LP_ZAP_PROGRAM_ID,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_EVM_CHAIN_SLUGS,
  HOLOSOL_FACILITATORS,
  HOLOSOL_MAX_GMA_KEYS,
  SOLANA_ACCEPTED_MINTS,
  SOLANA_MAINNET_CAIP2,
  buildAllSessionUrls,
  createHolosolConnectionConfig,
  createHolosolPlugin,
  decodeBase64Json,
  encodeBase64Json,
  getHolosolRpcUrl,
  getHolosolSessionUrl,
  redactSecrets,
  resolveHolosolChain,
} from "../src/index.mjs";

const TEST_PAYER = "331nEBz4i3XjyaUHVyHnpw9xBoW7D6P1qMPnUPd76Mth";
const ORCA_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const VALID_SOL_SIG =
  "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
const VALID_EVM_HASH = `0x${"ab".repeat(32)}`;
const BASE58_CHARS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function makeDeterministicPubkey(index) {
  let n = index + 1;
  let suffix = "";
  while (n > 0) {
    suffix = BASE58_CHARS[n % BASE58_CHARS.length] + suffix;
    n = Math.floor(n / BASE58_CHARS.length);
  }
  return ("1".repeat(44 - suffix.length) + suffix).slice(0, 44);
}

/**
 * Minimal replica of `sendaifun/solana-agent-kit` v2 `SolanaAgentKit` + `executeAction`
 * matching `packages/core/src/agent/index.ts` and `packages/core/src/utils/actionExecutor.ts`.
 */
class MockSolanaAgentKit {
  constructor(wallet, rpcUrl, config = {}) {
    this.wallet = wallet;
    this.connection = { rpcEndpoint: rpcUrl };
    this.config = config;
    this.plugins = new Map();
    this.methods = {};
    this.actions = [];
  }

  use(plugin) {
    if (this.plugins.has(plugin.name)) return this;
    plugin.initialize(this);
    for (const [methodName, method] of Object.entries(plugin.methods)) {
      if (this.methods[methodName]) {
        throw new Error(`Method ${methodName} already exists in methods`);
      }
      this.methods[methodName] = method.bind(plugin);
    }
    for (const action of plugin.actions) {
      this.actions.push(action);
    }
    this.plugins.set(plugin.name, plugin);
    return this;
  }
}

async function executeAction(action, agent, input) {
  try {
    const validated = action.schema.parse(input);
    const result = await action.handler(agent, validated);
    return { status: "success", ...result };
  } catch (error) {
    if (error.errors) {
      return {
        status: "error",
        message: "Validation error",
        details: error.errors,
        code: "VALIDATION_ERROR",
      };
    }
    return {
      status: "error",
      message: error.message,
      code: error.code || "EXECUTION_ERROR",
    };
  }
}

function make402Payload(url = "https://holosol.xyz/rpc", amount = "100") {
  return {
    x402Version: 2,
    resource: { url, serviceName: "Holosol x402 SuperRPC" },
    accepts: [
      {
        scheme: "exact",
        network: SOLANA_MAINNET_CAIP2,
        amount,
        asset: SOLANA_ACCEPTED_MINTS.USDC,
        payTo: "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
        maxTimeoutSeconds: 60,
        extra: {
          facilitator: HOLOSOL_FACILITATORS.payai.url,
          feePayer: HOLOSOL_FACILITATORS.payai.feePayer,
          symbol: "USDC",
          decimals: 6,
        },
      },
      {
        scheme: "exact",
        network: "eip155:8453",
        amount,
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0x8A193833B5a78DB53E70e3a4a4f9bbb5975F3FC1",
        maxTimeoutSeconds: 60,
        extra: {
          facilitator: HOLOSOL_FACILITATORS.payai.url,
          symbol: "USDC",
          decimals: 6,
        },
      },
    ],
    extensions: {
      bazaar: {
        info: { input: { type: "http", method: "POST" } },
      },
    },
    dynamicPricing: {
      liveUsdPerCredit: 0.00005,
      creditsRequired: 2,
      feePerCallUsd: 0.0001,
    },
  };
}

function makeWallet(overrides = {}) {
  return {
    publicKey: { toBase58: () => TEST_PAYER },
    signTransaction: async (tx) => ({ ...tx, signed: true, serialize: () => Buffer.from("signed-bytes") }),
    signAndSendTransaction: async () => ({ signature: VALID_SOL_SIG }),
    ...overrides,
  };
}

test("default export and factory conform to sendaifun/solana-agent-kit v2 Plugin interface", () => {
  assert.equal(HolosolPlugin.name, "holosol");
  assert.equal(typeof HolosolPlugin.initialize, "function");
  assert.ok(Array.isArray(HolosolPlugin.actions) && HolosolPlugin.actions.length === 10);
  assert.ok(typeof HolosolPlugin.methods.holosolGetMultipleAccounts === "function");
  assert.ok(typeof HolosolPlugin.methods.holosolClaimSession === "function");
  assert.ok(typeof HolosolPlugin.methods.ftlComposerIntent === "function");

  for (const action of HolosolPlugin.actions) {
    assert.equal(typeof action.name, "string");
    assert.ok(Array.isArray(action.similes) && action.similes.length >= 2);
    assert.equal(typeof action.description, "string");
    assert.ok(Array.isArray(action.examples) && action.examples.length >= 1);
    assert.equal(typeof action.schema.parse, "function");
    assert.equal(typeof action.schema.safeParse, "function");
    assert.equal(typeof action.handler, "function");
  }

  const plugin = createHolosolPlugin();
  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc", {
    OTHER_API_KEYS: { HOLOSOL_SESSION_TOKEN: "hs_cfg_token_123456" },
  })
    .use(plugin)
    .use(plugin); // idempotent re-use

  assert.equal(agent.actions.length, 10);
  assert.equal(
    agent.methods.holosolGetSessionUrl("solana"),
    "https://holosol.xyz/s/hs_cfg_token_123456"
  );
  assert.equal(
    agent.methods.holosolGetSessionUrl("4663"),
    "https://holosol.xyz/s/hs_cfg_token_123456/evm/robinhood"
  );
});

test("all 14 chains and aliases resolve to exact x402 RPC and Zero-SDK /s/<token> URLs", () => {
  assert.equal(HOLOSOL_CHAIN_SLUGS.length, 14);
  assert.equal(HOLOSOL_EVM_CHAIN_SLUGS.length, 13);

  assert.equal(getHolosolRpcUrl("solana"), "https://holosol.xyz/rpc");
  assert.equal(getHolosolRpcUrl("robinhood"), "https://holosol.xyz/evm/robinhood");
  assert.equal(getHolosolRpcUrl("4663"), "https://holosol.xyz/evm/robinhood");
  assert.equal(getHolosolRpcUrl("eth"), "https://holosol.xyz/evm/ethereum");
  assert.equal(getHolosolRpcUrl("op"), "https://holosol.xyz/evm/optimism");
  assert.equal(getHolosolRpcUrl("arb"), "https://holosol.xyz/evm/arbitrum");
  assert.equal(getHolosolRpcUrl("bsc"), "https://holosol.xyz/evm/bnb");
  assert.equal(resolveHolosolChain("4663")?.chainIdHex, "0x1237");

  const urls = buildAllSessionUrls("hs_tok_abc123");
  assert.equal(urls.solanaUrl, "https://holosol.xyz/s/hs_tok_abc123");
  assert.equal(Object.keys(urls.evmUrls).length, 13);
  assert.equal(Object.keys(urls.allUrls).length, 14);
  assert.equal(urls.evmUrls.base, "https://holosol.xyz/s/hs_tok_abc123/evm/base");
  assert.equal(urls.evmUrls.robinhood, "https://holosol.xyz/s/hs_tok_abc123/evm/robinhood");
  assert.equal(urls.evmUrls.elysium, "https://holosol.xyz/s/hs_tok_abc123/evm/elysium");

  assert.throws(() => getHolosolSessionUrl("solana", "../etc/passwd"), /Invalid Holosol session token/);
  assert.throws(() => getHolosolRpcUrl("nonexistent-chain"), /Unknown Holosol chain/);

  const connCfg = createHolosolConnectionConfig({ sessionToken: "hs_tok_abc123" });
  assert.equal(connCfg.endpoint, "https://holosol.xyz/s/hs_tok_abc123");
  assert.equal(typeof connCfg.config.fetch, "function");
});

test("Zero-SDK POST /x402/claim persists session and routes Solana + EVM calls via /s/<token>", async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });

    if (String(url) === "https://holosol.xyz/x402/claim") {
      return new Response(
        JSON.stringify({
          ok: true,
          sessionToken: "hs_claimed_999888",
          credits: 20000,
          usdValue: 1.0,
          asset: "USDC",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (String(url) === "https://holosol.xyz/s/hs_claimed_999888/evm/robinhood") {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1237" }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-holosol-credits-remaining": "19999",
            "x-holosol-credits-charged": "0",
          },
        }
      );
    }

    if (String(url) === "https://holosol.xyz/s/hs_claimed_999888") {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480900500 }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-holosol-credits-remaining": "19998",
            "x-holosol-credits-charged": "1",
          },
        }
      );
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({ baseFetch: mockFetch })
  );

  const claimed = await agent.methods.holosolClaimSession({
    chain: "solana",
    txSig: VALID_SOL_SIG,
  });

  assert.equal(claimed.ok, true);
  assert.equal(claimed.sessionToken, "hs_claimed_999888");
  assert.equal(claimed.solanaUrl, "https://holosol.xyz/s/hs_claimed_999888");
  assert.equal(claimed.evmUrls.robinhood, "https://holosol.xyz/s/hs_claimed_999888/evm/robinhood");
  assert.equal(claimed.credits, 20000);

  const rhRes = await agent.methods.holosolRpcCall({
    chain: "4663",
    method: "eth_chainId",
    params: [],
  });
  assert.equal(rhRes.chain, "robinhood");
  assert.equal(rhRes.result, "0x1237");
  assert.equal(rhRes.usedZeroSdkSession, true);
  assert.equal(rhRes.telemetry.creditsRemaining, 19999);
  assert.match(rhRes.url, /\[REDACTED_SESSION\]/);

  const solRes = await agent.methods.holosolRpcCall({
    chain: "solana",
    method: "getSlot",
  });
  assert.equal(solRes.result, 480900500);
  assert.equal(calls.length, 3);
});

test("/x402/claim validates EVM 0x hashes and rejects invalid inputs and 409 replays", async () => {
  let seenBody = null;
  const mockFetch = async (_url, init) => {
    seenBody = JSON.parse(init.body);
    if (seenBody.txHash === `0x${"ff".repeat(32)}`) {
      return new Response(JSON.stringify({ error: "Transaction already claimed" }), {
        status: 409,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({ ok: true, sessionToken: "hs_evm_777666", credits: 50000, asset: "ETH" }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({ baseFetch: mockFetch })
  );

  const ok = await agent.methods.holosolClaimSession({
    chain: "base",
    txHash: VALID_EVM_HASH,
  });
  assert.equal(ok.chain, "base");
  assert.equal(ok.caip2, "eip155:8453");
  assert.equal(seenBody.chain, "base");
  assert.equal(seenBody.txHash, VALID_EVM_HASH);

  await assert.rejects(
    () => agent.methods.holosolClaimSession({ chain: "base", txHash: "0xzz-bad" }),
    /Invalid EVM transaction hash/
  );
  await assert.rejects(
    () => agent.methods.holosolClaimSession({ chain: "solana", txSig: "short" }),
    /Invalid Solana transaction signature/
  );
  await assert.rejects(
    () => agent.methods.holosolClaimSession({ chain: "base", txHash: `0x${"ff".repeat(32)}` }),
    /409.*already claimed/i
  );
});

test("x402 v2 auto-payment handles HTTP 402 -> sign -> Bazaar echo -> retry 200 -> session reuse", async () => {
  let callCount = 0;
  let capturedSigHeader = null;
  let capturedSessionOnCall3 = null;
  let paymentResponseCb = null;

  const mockFetch = async (url, init = {}) => {
    callCount++;
    const headers = new Headers(init.headers);

    if (callCount === 1) {
      const req402 = make402Payload(String(url), "100");
      return new Response(JSON.stringify(req402), {
        status: 402,
        headers: {
          "content-type": "application/json",
          [HEADER_PAYMENT_REQUIRED]: encodeBase64Json(req402),
        },
      });
    }

    if (callCount === 2) {
      capturedSigHeader = headers.get(HEADER_PAYMENT_SIGNATURE);
      assert.ok(capturedSigHeader, "Expected PAYMENT-SIGNATURE on retry");
      const decoded = decodeBase64Json(capturedSigHeader);
      assert.equal(decoded.x402Version, 2);
      assert.equal(decoded.accepted.network, SOLANA_MAINNET_CAIP2);
      assert.equal(decoded.accepted.amount, "100");
      assert.ok(decoded.extensions?.bazaar, "Bazaar extension must be echoed");

      const payResp = {
        success: true,
        transaction: VALID_SOL_SIG,
        sessionToken: "hs_x402_session_abc",
      };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480901000 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          [HEADER_PAYMENT_RESPONSE]: encodeBase64Json(payResp),
          "x-holosol-credits-charged": "2",
        },
      });
    }

    capturedSessionOnCall3 = headers.get("x-holosol-session");
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480901001 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const plugin = createHolosolPlugin({
    baseFetch: mockFetch,
    facilitator: "payai",
    maxPaymentUsd: 0.01,
    onPaymentResponse: (r) => {
      paymentResponseCb = r;
    },
    payHandler: async ({ buildEnvelope }) => buildEnvelope({ transaction: "AQIDBA==" }),
  });

  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(plugin);

  const first = await agent.methods.holosolRpcCall({
    chain: "solana",
    method: "getSlot",
    useSessionUrl: false,
  });
  assert.equal(first.result, 480901000);
  assert.equal(paymentResponseCb?.sessionToken, "hs_x402_session_abc");

  const second = await agent.methods.holosolRpcCall({
    chain: "solana",
    method: "getSlot",
    useSessionUrl: false,
  });
  assert.equal(second.result, 480901001);
  assert.equal(capturedSessionOnCall3, "hs_x402_session_abc");
  assert.equal(callCount, 3);
});

test("x402 v2 enforces maxPaymentUsd guardrail and supports simulateOnly mode", async () => {
  const mock402Fetch = async (url) => {
    const req402 = make402Payload(String(url), "500000"); // $0.50 USDC
    return new Response(JSON.stringify(req402), {
      status: 402,
      headers: {
        "content-type": "application/json",
        [HEADER_PAYMENT_REQUIRED]: encodeBase64Json(req402),
      },
    });
  };

  const guardAgent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({
      baseFetch: mock402Fetch,
      maxPaymentUsd: 0.05,
      payHandler: async () => {
        throw new Error("payHandler must not run when quote exceeds maxPaymentUsd");
      },
    })
  );

  await assert.rejects(
    () => guardAgent.methods.holosolRpcCall({ chain: "solana", method: "getSlot" }),
    /exceeds maxPaymentUsd/
  );

  let seenQuote = null;
  const simAgent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({
      baseFetch: mock402Fetch,
      maxPaymentUsd: 1.0,
      simulateOnly: true,
      onQuote: (q) => {
        seenQuote = q;
      },
    })
  );

  await assert.rejects(
    () => simAgent.methods.holosolRpcCall({ chain: "solana", method: "getSlot" }),
    /simulate-only mode/
  );
  assert.equal(seenQuote?.amountUsd, 0.5);
  assert.equal(seenQuote?.facilitator, "payai");
});

test("Holosol 10k getMultipleAccounts fetches 10,000 keys in 1 auto-chunked call and supports clientChunkSize", async () => {
  const keys10k = Array.from({ length: HOLOSOL_MAX_GMA_KEYS }, (_, i) => makeDeterministicPubkey(i));
  const requestSizes = [];

  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.method, "getMultipleAccounts");
    const keys = body.params[0];
    requestSizes.push(keys.length);
    const values = keys.map((k, idx) =>
      idx % 2 === 0 ? { lamports: 1000 + idx, owner: "11111111111111111111111111111111", key: k } : null
    );
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: { context: { slot: 480902000 }, value: values },
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-holosol-auto-chunks": String(Math.ceil(keys.length / 100)),
          "x-holosol-credits-charged": String(1 + Math.ceil(keys.length / 10)),
        },
      }
    );
  };

  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({ baseFetch: mockFetch, sessionToken: "hs_gma_token_123" })
  );

  const res10k = await agent.methods.holosolGetMultipleAccounts(keys10k, { encoding: "base64" });
  assert.equal(res10k.count, 10_000);
  assert.equal(res10k.nonNullCount, 5_000);
  assert.equal(res10k.chunksRequested, 1);
  assert.equal(res10k.value[0].key, keys10k[0]);
  assert.equal(res10k.value[9998].key, keys10k[9998]);
  assert.equal(res10k.value[9999], null);
  assert.equal(res10k.telemetry.autoChunks, 100);
  assert.deepEqual(requestSizes, [10_000]);

  // Client-side chunking preserves exact order across chunks
  requestSizes.length = 0;
  const subset = keys10k.slice(0, 250);
  const chunked = await agent.methods.holosolGetMultipleAccounts(subset, {
    clientChunkSize: 100,
    encoding: "jsonParsed",
  });
  assert.equal(chunked.count, 250);
  assert.equal(chunked.chunksRequested, 3);
  assert.deepEqual(requestSizes, [100, 100, 50]);
  assert.equal(chunked.value[200].key, subset[200]);

  // Boundary & input validation
  await assert.rejects(() => agent.methods.holosolGetMultipleAccounts([]), /non-empty array/);
  await assert.rejects(
    () => agent.methods.holosolGetMultipleAccounts([...keys10k, makeDeterministicPubkey(99999)]),
    /up to 10000 keys/
  );
  await assert.rejects(
    () => agent.methods.holosolGetMultipleAccounts(["not-a-pubkey"]),
    /Invalid base58 Solana public key at index 0/
  );
});

test("Holosol 500k eth_getLogs and JSON-RPC batch work across EVM chains", async () => {
  const seen = [];
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url: String(url), body });
    if (Array.isArray(body)) {
      return new Response(
        JSON.stringify(body.map((b) => ({ jsonrpc: "2.0", id: b.id, result: "0x1" }))),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: [{ blockNumber: "0x1000010", topics: [] }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({ baseFetch: mockFetch })
  );

  const logs = await agent.methods.holosolGetLogs500k({
    chain: "robinhood",
    filter: { fromBlock: "0x1000000", toBlock: "0x107a120" },
  });
  assert.equal(logs.chain, "robinhood");
  assert.equal(logs.result.length, 1);
  assert.equal(seen[0].url, "https://holosol.xyz/evm/robinhood");
  assert.equal(seen[0].body.method, "eth_getLogs");

  const batch = await agent.methods.holosolRpcCall({
    chain: "base",
    batch: [
      { method: "eth_chainId" },
      { method: "eth_blockNumber" },
    ],
  });
  assert.equal(batch.result.length, 2);
  assert.equal(seen[1].url, "https://holosol.xyz/evm/base");
});

test("FTL /api/composer intent, yolo, batch (with lp-zap self-compose guard), learn, and venues", async () => {
  const requests = [];
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    requests.push({ url: u, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });

    if (u.endsWith("/api/composer/health")) {
      return new Response(
        JSON.stringify({
          ok: true,
          version: "4.1.0",
          programId: FTL_LP_ZAP_PROGRAM_ID,
          feeBps: FTL_LP_ZAP_FEE_BPS,
          indexedPrograms: 37,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (u.endsWith("/api/venues/solana")) {
      return new Response(
        JSON.stringify({
          count: 37,
          venues: [{ venue: "orca", program: ORCA_PROGRAM }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (u.endsWith("/api/composer/intent") || u.endsWith("/api/composer/yolo")) {
      const body = JSON.parse(init.body);
      const simOk = !body.intent.includes("FAIL_SIM");
      return new Response(
        JSON.stringify({
          intent: body.intent,
          payer: body.payer,
          composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
          composerFeeBps: FTL_LP_ZAP_FEE_BPS,
          programsConsidered: 37,
          plans: [
            {
              summary: "Atomic lp-zap SOL -> SOL/USDC LP on Meteora",
              verdict: simOk ? "ready" : "simulation-failed",
              confidence: simOk ? 0.96 : 0,
              transaction: Buffer.from("mock-versioned-tx").toString("base64"),
              simulation: { ok: simOk, err: simOk ? null : "InsufficientFundsForRent", unitsConsumed: 120000 },
              composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
              composerFeeBps: 1,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (u.endsWith("/api/composer/tx/batch")) {
      return new Response(
        JSON.stringify({
          ok: true,
          composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
          composerFeeBps: 1,
          transaction: Buffer.from("mock-batch-tx").toString("base64"),
          simulation: { ok: true, err: null, unitsConsumed: 85000 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (u.includes(`/api/composer/learn/${ORCA_PROGRAM}`)) {
      return new Response(
        JSON.stringify({
          address: ORCA_PROGRAM,
          recognizedAs: "orca",
          hasPublishedIdl: true,
          idlInstructionCount: 15,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    throw new Error(`Unexpected FTL URL: ${u}`);
  };

  let signedCount = 0;
  let sentCount = 0;
  const agent = new MockSolanaAgentKit(
    makeWallet({
      signTransaction: async (tx) => {
        signedCount++;
        return { ...tx, signed: true, serialize: () => Buffer.from("signed-lp-zap") };
      },
      signAndSendTransaction: async () => {
        sentCount++;
        return { signature: VALID_SOL_SIG };
      },
    }),
    "https://holosol.xyz/rpc"
  ).use(
    createHolosolPlugin({
      baseFetch: mockFetch,
      deserializeTransaction: (bytes) => ({ rawLen: bytes.length }),
    })
  );

  // Composer health & 37 venues
  const info = await agent.methods.ftlComposerInfo();
  assert.equal(info.programId, FTL_LP_ZAP_PROGRAM_ID);
  assert.equal(info.indexedPrograms, 37);

  const venues = await agent.methods.ftlListVenues();
  assert.equal(venues.count, 37);

  // Default intent compile+simulate does NOT sign or broadcast
  const planRes = await agent.methods.ftlComposerIntent({
    intent: "zap 1 SOL into SOL/USDC LP on Meteora",
  });
  assert.equal(planRes.payer, TEST_PAYER);
  assert.equal(planRes.composerProgramId, FTL_LP_ZAP_PROGRAM_ID);
  assert.equal(planRes.bestPlan.simulation.ok, true);
  assert.equal(signedCount, 0);
  assert.equal(sentCount, 0);

  // Explicit execute + signOnly signs without broadcasting
  const signedRes = await agent.methods.ftlComposerIntent({
    intent: "zap 1 SOL into SOL/USDC LP on Meteora",
    execute: true,
    signOnly: true,
  });
  assert.equal(signedRes.execution.mode, "signOnly");
  assert.equal(signedCount, 1);
  assert.equal(sentCount, 0);

  // Refuses execution if mainnet simulation failed
  await assert.rejects(
    () =>
      agent.methods.ftlComposerYolo({
        intent: "FAIL_SIM zap 999999 SOL",
        execute: true,
      }),
    /simulation failed/
  );

  // Valid custom batch succeeds
  const batchRes = await agent.methods.ftlComposerBatch({
    instructions: [{ programId: ORCA_PROGRAM, accounts: [], data: "AA==" }],
  });
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.composerProgramId, FTL_LP_ZAP_PROGRAM_ID);

  // Self-composition of ETZVHjJs... MUST be rejected client-side before hitting network
  const beforeCount = requests.length;
  await assert.rejects(
    () =>
      agent.methods.ftlComposerBatch({
        instructions: [{ programId: FTL_LP_ZAP_PROGRAM_ID, accounts: [], data: "" }],
      }),
    /Self-composition of lp-zap program/
  );
  assert.equal(requests.length, beforeCount, "Self-compose must be rejected before network fetch");

  // Learn Orca & reject invalid program ID
  const learned = await agent.methods.ftlComposerLearn(ORCA_PROGRAM);
  assert.equal(learned.recognizedAs, "orca");
  await assert.rejects(
    () => agent.methods.ftlComposerLearn("../etc/passwd"),
    /valid base58 Solana public key/
  );
});

test("SolanaAgentKit executeAction runs actions and enforces schema validation + secret redaction", async () => {
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith("/api/venues/solana")) {
      return new Response(JSON.stringify({ count: 37, venues: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (u.endsWith("/api/composer/health")) {
      return new Response(
        JSON.stringify({ ok: true, programId: FTL_LP_ZAP_PROGRAM_ID, feeBps: 1, indexedPrograms: 37 }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u.endsWith("/rpc") || u.includes("/s/")) {
      const body = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { context: { slot: 123 }, value: body.params[0].map(() => ({ lamports: 1 })) },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    throw new Error(`Unexpected URL: ${u}`);
  };

  const agent = new MockSolanaAgentKit(makeWallet(), "https://holosol.xyz/rpc").use(
    createHolosolPlugin({ baseFetch: mockFetch })
  );

  const gmaAction = agent.actions.find((a) => a.name === "HOLOSOL_GET_MULTIPLE_ACCOUNTS");
  assert.ok(gmaAction);

  const validExec = await executeAction(gmaAction, agent, {
    pubkeys: [makeDeterministicPubkey(1), makeDeterministicPubkey(2)],
  });
  assert.equal(validExec.status, "success");
  assert.equal(validExec.count, 2);

  const invalidExec = await executeAction(gmaAction, agent, { pubkeys: [] });
  assert.equal(invalidExec.status, "error");
  assert.equal(invalidExec.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(invalidExec.details) && invalidExec.details.length >= 1);

  const venuesAction = agent.actions.find((a) => a.name === "FTL_LIST_VENUES");
  const venuesExec = await executeAction(venuesAction, agent, {});
  assert.equal(venuesExec.status, "success");
  assert.equal(venuesExec.count, 37);
  assert.equal(venuesExec.composerProgramId, FTL_LP_ZAP_PROGRAM_ID);

  // Secret redaction check
  const dirty = `url=https://holosol.xyz/s/hs_secret_123456 Bearer supersecret123 api-key=helius_999 sig=${VALID_SOL_SIG}`;
  const clean = redactSecrets(dirty);
  assert.ok(!clean.includes("hs_secret_123456"));
  assert.ok(!clean.includes("supersecret123"));
  assert.ok(!clean.includes("helius_999"));
  assert.ok(!clean.includes(VALID_SOL_SIG));
});
