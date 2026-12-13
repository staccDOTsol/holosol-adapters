import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  HEADER_AUTO_CHUNKS,
  HEADER_CREDITS_CHARGED,
  HEADER_CREDITS_REMAINING,
  HEADER_HOLOSOL_SESSION,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HEADER_TRIAL_REMAINING,
  HOLOSOL_ALL_CHAINS,
  HOLOSOL_EVM_CHAINS,
  HolosolPaymentRequiredError,
  HolosolRpcError,
  X402_VERSION,
  buildEip3009TypedData,
  claimHolosolSession,
  createHolosolFetch,
  createHolosolTransports,
  decodeBase64Json,
  encodeBase64Json,
  getHolosolEvmUrl,
  getHolosolRpcUrl,
  holosolChains,
  holosolChainsById,
  holosolChainsBySlug,
  holosolTransport,
  redactSecrets,
  resolveChain,
  resolveEvmChain,
  robinhoodChain,
  selectX402Rail,
  validateSessionToken,
} from "../src/index.mjs";

const SAMPLE_BAZAAR = {
  info: {
    input: {
      type: "http",
      method: "POST",
      bodyType: "json",
      body: { jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] },
    },
    output: {
      type: "json",
      example: { jsonrpc: "2.0", id: 1, result: "0x1" },
    },
  },
};

function make402Envelope({ url = "https://holosol.xyz/evm/robinhood", amount = "100" } = {}) {
  return {
    x402Version: 2,
    error: "PAYMENT-SIGNATURE header or funded session token required",
    resource: {
      url,
      serviceName: "Holosol x402 SuperRPC",
      mimeType: "application/json",
    },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount,
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
        maxTimeoutSeconds: 60,
        extra: {
          facilitator: "https://facilitator.payai.network",
          symbol: "USDC",
          decimals: 6,
          name: "USD Coin",
          version: "2",
          chainName: "Base",
        },
      },
      {
        scheme: "exact",
        network: "eip155:1",
        amount,
        asset: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
        payTo: "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
        maxTimeoutSeconds: 60,
        extra: {
          facilitator: "https://facilitator.ultravioletadao.xyz",
          symbol: "USDC",
          decimals: 6,
          name: "USD Coin",
          version: "2",
          chainName: "Ethereum",
        },
      },
      {
        scheme: "exact",
        network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        amount,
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
    ],
    extensions: {
      bazaar: SAMPLE_BAZAAR,
    },
  };
}

describe("Holosol chain registry (13 EVM chains incl. Robinhood 4663 + Solana)", () => {
  it("exposes all 13 EVM chains and 14 total chains with accurate chain IDs and URLs", () => {
    const evmSlugs = Object.keys(HOLOSOL_EVM_CHAINS);
    assert.equal(evmSlugs.length, 13);
    assert.equal(Object.keys(HOLOSOL_ALL_CHAINS).length, 14);
    assert.equal(holosolChains.length, 13);

    const expected = [
      ["ethereum", 1, "0x1", "eip155:1"],
      ["base", 8453, "0x2105", "eip155:8453"],
      ["arbitrum", 42161, "0xa4b1", "eip155:42161"],
      ["optimism", 10, "0xa", "eip155:10"],
      ["polygon", 137, "0x89", "eip155:137"],
      ["avalanche", 43114, "0xa86a", "eip155:43114"],
      ["bnb", 56, "0x38", "eip155:56"],
      ["monad", 143, "0x8f", "eip155:143"],
      ["sei", 1329, "0x531", "eip155:1329"],
      ["xlayer", 196, "0xc4", "eip155:196"],
      ["hyperevm", 999, "0x3e7", "eip155:999"],
      ["elysium", 99901, "0x1863d", "eip155:99901"],
      ["robinhood", 4663, "0x1237", "eip155:4663"],
    ];

    for (const [slug, id, hex, caip2] of expected) {
      assert.equal(resolveEvmChain(slug)?.id, id);
      assert.equal(resolveEvmChain(id)?.slug, slug);
      assert.equal(resolveEvmChain(hex)?.slug, slug);
      assert.equal(resolveEvmChain(caip2)?.slug, slug);
      assert.equal(resolveEvmChain({ id })?.slug, slug);
      assert.equal(holosolChainsBySlug[slug].id, id);
      assert.equal(holosolChainsById[id].holosol.slug, slug);
      assert.equal(getHolosolEvmUrl(slug), `https://holosol.xyz/evm/${slug}`);
      assert.equal(
        getHolosolEvmUrl(id, { sessionToken: "hs_demo12345" }),
        `https://holosol.xyz/s/hs_demo12345/evm/${slug}`
      );
    }

    assert.equal(robinhoodChain.id, 4663);
    assert.equal(robinhoodChain.holosol.chainIdHex, "0x1237");
    assert.equal(robinhoodChain.rpcUrls.default.http[0], "https://holosol.xyz/evm/robinhood");
    assert.equal(resolveChain("solana")?.caip2, "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
    assert.equal(
      getHolosolRpcUrl({ chain: "solana", sessionToken: "hs_demo12345" }),
      "https://holosol.xyz/s/hs_demo12345"
    );
  });

  it("rejects unknown chains and malformed session tokens (path traversal defense)", () => {
    assert.equal(resolveEvmChain("nonexistent"), null);
    assert.throws(() => getHolosolEvmUrl("nonexistent"), /Unknown Holosol EVM chain/);
    assert.throws(() => validateSessionToken("../etc/passwd"), /Invalid Holosol sessionToken/);
    assert.throws(() => validateSessionToken("tok/evm/base"), /Invalid Holosol sessionToken/);
    assert.throws(() => validateSessionToken("tok?foo=bar"), /Invalid Holosol sessionToken/);
    assert.throws(() => validateSessionToken(""), /Invalid Holosol sessionToken/);
  });
});

describe("Wagmi v2 and viem v2 transport contract", () => {
  it("infers chain from Wagmi/viem factory argument and supports createHolosolTransports() for all 13 chains", async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1237" }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          [HEADER_TRIAL_REMAINING]: "4",
        },
      });
    };

    const factory = holosolTransport({ fetchFn: mockFetch });
    const instance = factory({ chain: robinhoodChain });

    assert.equal(instance.config.type, "holosol");
    assert.equal(instance.config.key, "holosol-robinhood");
    assert.equal(instance.value.url, "https://holosol.xyz/evm/robinhood");

    const chainId = await instance.request({ method: "eth_chainId" });
    assert.equal(chainId, "0x1237");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://holosol.xyz/evm/robinhood");
    assert.equal(instance.value.getLastMeta().trialRemaining, 4);

    const allTransports = createHolosolTransports({ sessionToken: "hs_universal_01", fetchFn: mockFetch });
    assert.equal(Object.keys(allTransports).length, 13);
    assert.ok(allTransports[4663]);
    assert.ok(allTransports[8453]);
    assert.equal(
      allTransports[4663]().value.url,
      "https://holosol.xyz/s/hs_universal_01/evm/robinhood"
    );
  });

  it("supports Zero-SDK plain-URL sessionToken mode and tracks credits + 500k eth_getLogs auto-chunks", async () => {
    const seen = [];
    const seenCredits = [];
    const mockFetch = async (url, init) => {
      seen.push({ url, headers: Object.fromEntries(new Headers(init.headers).entries()), body: JSON.parse(init.body) });
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: [{ address: "0x0000000000000000000000000000000000000001", blockNumber: "0x100" }],
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            [HEADER_CREDITS_REMAINING]: "19700",
            [HEADER_CREDITS_CHARGED]: "300",
            [HEADER_AUTO_CHUNKS]: "100",
          },
        }
      );
    };

    const transport = holosolTransport({
      chain: "robinhood",
      sessionToken: "hs_plain_url_tok",
      fetchFn: mockFetch,
      onCreditsRemaining: (rem) => seenCredits.push(rem),
    })();

    const logs = await transport.request({
      method: "eth_getLogs",
      params: [{ fromBlock: "0x1", toBlock: "0x7a120" }],
    });

    assert.equal(logs.length, 1);
    assert.equal(seen[0].url, "https://holosol.xyz/s/hs_plain_url_tok/evm/robinhood");
    assert.equal(seen[0].headers[HEADER_HOLOSOL_SESSION.toLowerCase()], undefined);
    assert.deepEqual(seenCredits, [19700]);
    assert.equal(transport.value.getLastMeta().autoChunks, 100);
    assert.equal(transport.value.getLastMeta().creditsCharged, 300);
  });

  it("supports header sessionMode when explicitly requested", async () => {
    const seen = [];
    const mockFetch = async (url, init) => {
      seen.push({ url, headers: new Headers(init.headers) });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x99" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const transport = holosolTransport({
      chain: "base",
      sessionToken: "hs_header_tok",
      sessionMode: "header",
      fetchFn: mockFetch,
    })();

    await transport.request({ method: "eth_blockNumber" });
    assert.equal(seen[0].url, "https://holosol.xyz/evm/base");
    assert.equal(seen[0].headers.get(HEADER_HOLOSOL_SESSION), "hs_header_tok");
  });
});

describe("Zero-SDK /x402/claim flow (all 14 chains)", () => {
  it("claims a universal session token from EVM txHash and Solana txSig", async () => {
    const posted = [];
    const mockFetch = async (url, init) => {
      posted.push({ url, body: JSON.parse(init.body) });
      return new Response(
        JSON.stringify({
          sessionToken: "hs_claimed_universal_99",
          credits: 20000,
          usdValue: 1.0,
          url: "https://holosol.xyz/s/hs_claimed_universal_99",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const evmHash = "0x" + "ab".repeat(32);
    const evmClaim = await claimHolosolSession({
      chain: 4663,
      txHash: evmHash,
      fetchFn: mockFetch,
    });
    assert.equal(posted[0].url, "https://holosol.xyz/x402/claim");
    assert.deepEqual(posted[0].body, { chain: "robinhood", txHash: evmHash });
    assert.equal(evmClaim.sessionToken, "hs_claimed_universal_99");
    assert.equal(evmClaim.solanaUrl, "https://holosol.xyz/s/hs_claimed_universal_99");
    assert.equal(evmClaim.evmUrls.robinhood, "https://holosol.xyz/s/hs_claimed_universal_99/evm/robinhood");
    assert.equal(evmClaim.getUrl("base"), "https://holosol.xyz/s/hs_claimed_universal_99/evm/base");
    assert.equal(evmClaim.credits, 20000);

    const solSig = "5".repeat(88);
    const solClaim = await claimHolosolSession({
      chain: "solana",
      txSig: solSig,
      fetchFn: mockFetch,
    });
    assert.deepEqual(posted[1].body, { chain: "solana", txSig: solSig });
    assert.equal(solClaim.evmUrls.ethereum, "https://holosol.xyz/s/hs_claimed_universal_99/evm/ethereum");
  });

  it("lazily claims session on first paid call while keeping free eth_chainId probe instant", async () => {
    const urls = [];
    const mockFetch = async (url, init) => {
      urls.push(url);
      if (url.endsWith("/x402/claim")) {
        return new Response(JSON.stringify({ sessionToken: "hs_lazy_777", credits: 10000 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      const body = JSON.parse(init.body);
      const result = body.method === "eth_chainId" ? "0x1237" : "0xabc";
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const transport = holosolTransport({
      chain: "robinhood",
      claim: { chain: "base", txHash: "0x" + "cd".repeat(32) },
      fetchFn: mockFetch,
    })();

    // Free probe skips claim
    assert.equal(await transport.request({ method: "eth_chainId" }), "0x1237");
    assert.deepEqual(urls, ["https://holosol.xyz/evm/robinhood"]);

    // First paid call triggers /x402/claim once and routes over /s/<token>/evm/robinhood
    assert.equal(await transport.request({ method: "eth_blockNumber" }), "0xabc");
    assert.equal(await transport.request({ method: "eth_gasPrice" }), "0xabc");
    assert.deepEqual(urls, [
      "https://holosol.xyz/evm/robinhood",
      "https://holosol.xyz/x402/claim",
      "https://holosol.xyz/s/hs_lazy_777/evm/robinhood",
      "https://holosol.xyz/s/hs_lazy_777/evm/robinhood",
    ]);
  });
});

describe("x402 v2 automatic payment negotiation", () => {
  it("handles HTTP 402 via Wagmi/viem WalletClient EIP-3009 signTypedData, echoes Bazaar, and caches sessionToken", async () => {
    const requests = [];
    const typedDataCalls = [];
    const settledReceipts = [];

    const mockWalletClient = {
      account: { address: "0x1111111111111111111111111111111111111111" },
      async signTypedData(args) {
        typedDataCalls.push(args);
        return "0x" + "ee".repeat(65);
      },
    };

    const mockFetch = async (url, init) => {
      const headers = new Headers(init.headers);
      requests.push({ url, paymentSig: headers.get(HEADER_PAYMENT_SIGNATURE) });

      if (url.includes("/s/hs_reusable_after_402/")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, result: "0x102" }), {
          status: 200,
          headers: { "content-type": "application/json", [HEADER_CREDITS_REMAINING]: "98" },
        });
      }

      if (!headers.get(HEADER_PAYMENT_SIGNATURE)) {
        const envelope = make402Envelope({ url: "https://holosol.xyz/evm/robinhood" });
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...envelope }), {
          status: 402,
          headers: {
            "content-type": "application/json",
            [HEADER_PAYMENT_REQUIRED]: encodeBase64Json(envelope),
          },
        });
      }

      const receipt = {
        success: true,
        transaction: "0x" + "99".repeat(32),
        network: "eip155:8453",
        creditsCharged: 2,
        sessionToken: "hs_reusable_after_402",
      };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x101" }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          [HEADER_PAYMENT_RESPONSE]: encodeBase64Json(receipt),
        },
      });
    };

    const transport = holosolTransport({
      chain: "robinhood",
      signer: mockWalletClient,
      fetchFn: mockFetch,
      onPaymentSettled: (receipt) => settledReceipts.push(receipt),
    })();

    // Call 1: hits 402 -> EIP-3009 signs -> retries with PAYMENT-SIGNATURE -> caches sessionToken
    const block1 = await transport.request({ method: "eth_blockNumber" });
    assert.equal(block1, "0x101");
    assert.equal(typedDataCalls.length, 1);
    assert.equal(typedDataCalls[0].primaryType, "TransferWithAuthorization");
    assert.equal(typedDataCalls[0].domain.chainId, 8453);
    assert.equal(typedDataCalls[0].domain.name, "USD Coin");
    assert.equal(typedDataCalls[0].message.value, 100n);

    const decodedSig = decodeBase64Json(requests[1].paymentSig);
    assert.equal(decodedSig.x402Version, X402_VERSION);
    assert.equal(decodedSig.accepted.network, "eip155:8453");
    assert.equal(decodedSig.payload.signature, "0x" + "ee".repeat(65));
    assert.equal(decodedSig.payload.authorization.from, "0x1111111111111111111111111111111111111111");
    assert.deepEqual(decodedSig.extensions.bazaar, SAMPLE_BAZAAR);
    assert.equal(settledReceipts.length, 1);
    assert.equal(transport.value.getSessionToken(), "hs_reusable_after_402");

    // Call 2: automatically uses cached Zero-SDK plain URL /s/hs_reusable_after_402/evm/robinhood without re-signing!
    const block2 = await transport.request({ method: "eth_blockNumber" });
    assert.equal(block2, "0x102");
    assert.equal(typedDataCalls.length, 1);
    assert.equal(requests[2].url, "https://holosol.xyz/s/hs_reusable_after_402/evm/robinhood");
  });

  it("handles exhausted session token by clearing it and falling back to custom async signer", async () => {
    const seenUrls = [];
    const mockFetch = async (url, init) => {
      const headers = new Headers(init.headers);
      seenUrls.push(url);
      if (url.includes("/s/hs_empty_session/")) {
        return new Response(JSON.stringify(make402Envelope({ url: "https://holosol.xyz/evm/base" })), {
          status: 402,
          headers: {
            "content-type": "application/json",
            [HEADER_PAYMENT_REQUIRED]: encodeBase64Json(make402Envelope({ url: "https://holosol.xyz/evm/base" })),
          },
        });
      }
      assert.ok(headers.get(HEADER_PAYMENT_SIGNATURE), "expected PAYMENT-SIGNATURE on retry");
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x42" }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          [HEADER_HOLOSOL_SESSION]: "hs_fresh_session",
        },
      });
    };

    const transport = holosolTransport({
      chain: "base",
      sessionToken: "hs_empty_session",
      signer: async (_required, { rail }) => ({
        accepted: rail,
        payload: { customProof: "ok" },
      }),
      fetchFn: mockFetch,
    })();

    const res = await transport.request({ method: "eth_blockNumber" });
    assert.equal(res, "0x42");
    assert.deepEqual(seenUrls, [
      "https://holosol.xyz/s/hs_empty_session/evm/base",
      "https://holosol.xyz/evm/base",
    ]);
    assert.equal(transport.value.getSessionToken(), "hs_fresh_session");
  });

  it("enforces maxPaymentUsd safety cap (without retrying), simulateOnly mode, and actionable 402 errors without signer", async () => {
    let fetchHits = 0;
    const expensiveFetch = async () => {
      fetchHits++;
      const env = make402Envelope({ amount: "500000" }); // $0.50 USDC
      return new Response(JSON.stringify(env), {
        status: 402,
        headers: {
          "content-type": "application/json",
          [HEADER_PAYMENT_REQUIRED]: encodeBase64Json(env),
        },
      });
    };

    const cappedTransport = holosolTransport({
      chain: "base",
      signer: async () => ({ payload: { ok: true } }),
      maxPaymentUsd: 0.05,
      retryCount: 3,
      fetchFn: expensiveFetch,
    })();

    await assert.rejects(
      () => cappedTransport.request({ method: "eth_blockNumber" }),
      /exceeds maxPaymentUsd/
    );
    assert.equal(fetchHits, 1, "maxPaymentUsd cap must fail immediately without retrying");

    // Missing signer yields HolosolPaymentRequiredError pointing to /x402/claim
    const unsignedTransport = holosolTransport({
      chain: "base",
      fetchFn: expensiveFetch,
    })();
    await assert.rejects(
      () => unsignedTransport.request({ method: "eth_blockNumber" }),
      (err) => {
        assert.ok(err instanceof HolosolPaymentRequiredError);
        assert.equal(err.status, 402);
        assert.equal(err.claimUrl, "https://holosol.xyz/x402/claim");
        assert.match(err.message, /\/x402\/claim/);
        return true;
      }
    );

    // simulateOnly returns parsed quote without calling signer
    let signerCalled = false;
    const quotes = [];
    const simFetch = createHolosolFetch({
      chain: "base",
      simulateOnly: true,
      signer: async () => {
        signerCalled = true;
        return "";
      },
      onQuote: (q) => quotes.push(q),
      fetchFn: expensiveFetch,
    });
    const simRes = await simFetch("https://holosol.xyz/evm/base", { method: "POST", body: "{}" });
    assert.equal(simRes.status, 402);
    assert.equal(signerCalled, false);
    assert.equal(quotes.length, 1);
    assert.equal(quotes[0].estimatedUsd, 0.5);
  });

  it("selects matching chain rail when available and constructs valid EIP-3009 typed data", () => {
    const env = make402Envelope();
    const ethRail = selectX402Rail(env, { chain: "ethereum" });
    assert.equal(ethRail.network, "eip155:1");

    const solRail = selectX402Rail(env, { network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" });
    assert.equal(solRail.extra.feePayer, "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq");

    const { typedData, authorization } = buildEip3009TypedData(
      ethRail,
      "0x2222222222222222222222222222222222222222",
      { nowSec: 1_800_000_000, nonce: "0x" + "11".repeat(32) }
    );
    assert.equal(typedData.domain.chainId, 1);
    assert.equal(authorization.validAfter, String(1_800_000_000 - 60));
    assert.equal(authorization.validBefore, String(1_800_000_000 + 60));
    assert.equal(authorization.nonce, "0x" + "11".repeat(32));
  });
});

describe("Batching, retries, and secret redaction", () => {
  it("batches concurrent JSON-RPC calls into one HTTP request when batch: true", async () => {
    let httpCalls = 0;
    const mockFetch = async (_url, init) => {
      httpCalls++;
      const batch = JSON.parse(init.body);
      assert.ok(Array.isArray(batch));
      assert.equal(batch.length, 3);
      return new Response(
        JSON.stringify(
          batch.map((req) => ({
            jsonrpc: "2.0",
            id: req.id,
            result: `${req.method}:ok`,
          }))
        ),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const transport = holosolTransport({
      chain: "arbitrum",
      sessionToken: "hs_batch_tok",
      batch: { wait: 5, batchSize: 10 },
      fetchFn: mockFetch,
    })();

    const [r1, r2, r3] = await Promise.all([
      transport.request({ method: "eth_blockNumber" }),
      transport.request({ method: "eth_gasPrice" }),
      transport.request({ method: "net_version" }),
    ]);

    assert.equal(httpCalls, 1);
    assert.equal(r1, "eth_blockNumber:ok");
    assert.equal(r2, "eth_gasPrice:ok");
    assert.equal(r3, "net_version:ok");
  });

  it("retries transient HTTP 503 responses and redacts session tokens from fatal errors", async () => {
    let attempts = 0;
    const flakyFetch = async () => {
      attempts++;
      if (attempts < 2) {
        return new Response("upstream busy", { status: 503 });
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x7" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const transport = holosolTransport({
      chain: "monad",
      retryCount: 2,
      retryDelay: 1,
      fetchFn: flakyFetch,
    })();
    assert.equal(await transport.request({ method: "eth_blockNumber" }), "0x7");
    assert.equal(attempts, 2);

    const leakUrlFetch = async (url) =>
      new Response(`bad gateway for ${url} with Bearer secret_token_123456`, { status: 400 });

    const errorTransport = holosolTransport({
      chain: "robinhood",
      sessionToken: "hs_supersecret_999",
      retryCount: 0,
      fetchFn: leakUrlFetch,
    })();

    await assert.rejects(
      () => errorTransport.request({ method: "eth_blockNumber" }),
      (err) => {
        assert.ok(err instanceof HolosolRpcError);
        assert.equal(err.message.includes("hs_supersecret_999"), false);
        assert.equal(err.details.includes("hs_supersecret_999"), false);
        assert.equal(err.details.includes("secret_token_123456"), false);
        assert.match(err.details, /\/s\/\[REDACTED_SESSION\]\/evm\/robinhood/);
        return true;
      }
    );

    assert.equal(
      redactSecrets("https://holosol.xyz/s/hs_abc12345/evm/base"),
      "https://holosol.xyz/s/[REDACTED_SESSION]/evm/base"
    );
  });
});
