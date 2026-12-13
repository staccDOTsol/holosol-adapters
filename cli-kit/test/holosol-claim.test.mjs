import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALL_CHAIN_SLUGS,
  EVM_CHAIN_SLUGS,
  CHAINS,
  DEFAULT_BASE_URL,
  SOLANA_TREASURY,
  EVM_TREASURY,
  resolveChain,
  validateSessionToken,
  validateTxHash,
  normalizeBaseUrl,
  shellQuote,
  maskToken,
  buildSessionUrl,
  buildSessionUrls,
  buildDirectUrls,
  buildEnvMap,
  formatShellExports,
  formatDotenv,
  formatFoundryToml,
  extractTokenFromResponse,
  parsePaymentRequiredHeader,
  decodePaymentResponseHeader,
  selectPreferredAccept,
  claimSession,
  probeX402,
  callRpcX402,
  probeFreeEndpoints
} from "../holosol-claim.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../holosol-claim.mjs");

const VALID_SOL_SIG =
  "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp11111111111111111111111111111111111111111111111111111111";
const VALID_EVM_HASH =
  "0x" + "ab12cd34".repeat(8);
const SAMPLE_TOKEN = "hs_live_testToken_9876543210";

function startMockHolosolServer() {
  const claimed = new Set();
  const sampleAccepts = [
    {
      scheme: "exact",
      network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
      amount: "100",
      asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      payTo: SOLANA_TREASURY,
      extra: {
        credits: 2,
        feePayer: "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq",
        facilitator: "https://facilitator.payai.network",
        symbol: "USDC",
        decimals: 6
      }
    },
    {
      scheme: "exact",
      network: "eip155:8453",
      amount: "100",
      asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      payTo: EVM_TREASURY,
      extra: {
        credits: 2,
        facilitator: "https://x402.dexter.cash",
        symbol: "USDC",
        decimals: 6
      }
    }
  ];

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    let jsonBody = null;
    try {
      jsonBody = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON" }));
      return;
    }

    if (req.method === "POST" && req.url === "/x402/claim") {
      const chain = jsonBody?.chain;
      const hash = jsonBody?.txHash || jsonBody?.txSig;
      if (!chain || !hash) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Missing chain or txHash" }));
        return;
      }
      const key = `${chain}:${String(hash).toLowerCase()}`;
      if (claimed.has(key)) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Transaction already claimed" }));
        return;
      }
      claimed.add(key);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          token: SAMPLE_TOKEN,
          credits: 20000,
          usdValue: 1.0,
          asset: chain === "solana" ? "USDC" : "ETH",
          sessionUrl: `http://127.0.0.1/s/${SAMPLE_TOKEN}`
        })
      );
      return;
    }

    // Zero-SDK plain session endpoints: /s/<token> and /s/<token>/evm/<chain>
    if (req.method === "POST" && req.url.startsWith(`/s/${SAMPLE_TOKEN}`)) {
      const evmMatch = req.url.match(/^\/s\/[^/]+\/evm\/([a-z0-9]+)$/);
      const isSol = req.url === `/s/${SAMPLE_TOKEN}`;
      if (isSol || evmMatch) {
        const result = isSol ? 480900123 : CHAINS[evmMatch[1]]?.chainIdHex || "0x1";
        res.writeHead(200, {
          "Content-Type": "application/json",
          "X-Holosol-Credits-Remaining": "19998"
        });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: jsonBody?.id ?? 1, result }));
        return;
      }
    }

    // Direct x402 v2 endpoints: /rpc and /evm/<chain>
    if (
      req.method === "POST" &&
      (req.url === "/rpc" || req.url.startsWith("/evm/"))
    ) {
      const method = jsonBody?.method;
      const force402 = req.headers["x-holosol-force-402"] === "1";
      if (!force402 && (method === "getVersion" || method === "eth_chainId")) {
        const slug = req.url === "/rpc" ? "solana" : req.url.slice("/evm/".length);
        const result =
          slug === "solana"
            ? { "solana-core": "5.0.0-alpha.1" }
            : CHAINS[slug]?.chainIdHex || "0x1";
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
        return;
      }

      const sig = req.headers["payment-signature"];
      if (!sig) {
        const reqObj = {
          x402Version: 2,
          resource: { url: `http://127.0.0.1${req.url}` },
          accepts: sampleAccepts
        };
        const b64 = Buffer.from(JSON.stringify(reqObj)).toString("base64");
        res.writeHead(402, {
          "Content-Type": "application/json",
          "PAYMENT-REQUIRED": b64
        });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, ...reqObj }));
        return;
      }

      const payResp = Buffer.from(
        JSON.stringify({
          txSig: VALID_SOL_SIG,
          creditsCharged: 2,
          sessionToken: SAMPLE_TOKEN
        })
      ).toString("base64");
      res.writeHead(200, {
        "Content-Type": "application/json",
        "PAYMENT-RESPONSE": payResp
      });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: req.url === "/rpc" ? 480900999 : "0x123456"
        })
      );
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not Found" }));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r))
      });
    });
  });
}

test("14-chain registry and alias resolution", () => {
  assert.equal(ALL_CHAIN_SLUGS.length, 14);
  assert.equal(EVM_CHAIN_SLUGS.length, 13);
  assert.equal(resolveChain("sol").slug, "solana");
  assert.equal(resolveChain("eth").slug, "ethereum");
  assert.equal(resolveChain("8453").slug, "base");
  assert.equal(resolveChain("eip155:42161").slug, "arbitrum");
  assert.equal(resolveChain("op").slug, "optimism");
  assert.equal(resolveChain("matic").slug, "polygon");
  assert.equal(resolveChain("avax").slug, "avalanche");
  assert.equal(resolveChain("bsc").slug, "bnb");
  assert.equal(resolveChain("mon").slug, "monad");
  assert.equal(resolveChain("1329").slug, "sei");
  assert.equal(resolveChain("okx").slug, "xlayer");
  assert.equal(resolveChain("hype").slug, "hyperevm");
  assert.equal(resolveChain("els").slug, "elysium");
  assert.equal(resolveChain("4663").slug, "robinhood");
  assert.equal(resolveChain("0x1237").slug, "robinhood");
});

test("adversarial input validation rejects malformed chains, hashes, tokens, and URLs", () => {
  assert.throws(() => resolveChain("../etc"), /Invalid chain/);
  assert.throws(() => resolveChain("unknown-chain"), /Unsupported chain/);
  assert.throws(() => validateTxHash("solana", "not-base58-0OIl"), /Invalid Solana/);
  assert.throws(() => validateTxHash("base", "0xzz"), /Invalid EVM/);
  assert.throws(() => validateTxHash("base", "../etc/passwd"), /Malformed/);
  assert.throws(() => validateSessionToken("short"), /Invalid session token/);
  assert.throws(() => validateSessionToken("tok;rm -rf /"), /Invalid session token/);
  assert.throws(() => validateSessionToken("tok..traversal"), /Invalid session token/);
  assert.throws(() => normalizeBaseUrl("javascript:alert(1)"), /Unsupported base URL/);
  assert.throws(() => normalizeBaseUrl("https://user:pass@holosol.xyz"), /credentials/);
  assert.equal(shellQuote("abc'def"), "'abc'\\''def'");
  assert.equal(maskToken("hs_live_1234567890"), "hs_l...7890");
});

test("buildSessionUrls, buildDirectUrls, buildEnvMap, and formatters cover all 14 chains", () => {
  const urls = buildSessionUrls(SAMPLE_TOKEN, DEFAULT_BASE_URL);
  assert.equal(Object.keys(urls).length, 14);
  assert.equal(urls.solana, `https://holosol.xyz/s/${SAMPLE_TOKEN}`);
  for (const slug of EVM_CHAIN_SLUGS) {
    assert.equal(urls[slug], `https://holosol.xyz/s/${SAMPLE_TOKEN}/evm/${slug}`);
  }

  const direct = buildDirectUrls(DEFAULT_BASE_URL);
  assert.equal(direct.solana, "https://holosol.xyz/rpc");
  assert.equal(direct.robinhood, "https://holosol.xyz/evm/robinhood");

  const env = buildEnvMap(SAMPLE_TOKEN, { activeChain: "robinhood" });
  assert.equal(env.SOLANA_RPC_URL, `https://holosol.xyz/s/${SAMPLE_TOKEN}`);
  assert.equal(env.ETH_RPC_URL, `https://holosol.xyz/s/${SAMPLE_TOKEN}/evm/robinhood`);
  assert.equal(env.FOUNDRY_ETH_RPC_URL, env.ETH_RPC_URL);
  assert.equal(env.ANVIL_FORK_URL, env.ETH_RPC_URL);
  assert.equal(env.RPC_URL, env.ETH_RPC_URL);
  assert.equal(env.ROBINHOOD_RPC_URL, env.ETH_RPC_URL);
  assert.equal(env.HOLOSOL_RPC_SOLANA, env.SOLANA_RPC_URL);

  const sh = formatShellExports(SAMPLE_TOKEN, { activeChain: "base" });
  assert.match(sh, /export SOLANA_RPC_URL='https:\/\/holosol\.xyz\/s\/hs_live_testToken_9876543210'/);
  assert.match(sh, /export ETH_RPC_URL='https:\/\/holosol\.xyz\/s\/hs_live_testToken_9876543210\/evm\/base'/);

  const dotenv = formatDotenv(SAMPLE_TOKEN, { activeChain: "solana" });
  assert.match(dotenv, /^SOLANA_RPC_URL=https:\/\/holosol\.xyz\/s\//m);

  const toml = formatFoundryToml(SAMPLE_TOKEN);
  assert.match(toml, /^\[rpc_endpoints\]/);
  for (const slug of EVM_CHAIN_SLUGS) {
    assert.match(toml, new RegExp(`${slug} = "https://holosol\\.xyz/s/${SAMPLE_TOKEN}/evm/${slug}"`));
  }
});

test("extractTokenFromResponse handles all plausible /x402/claim response shapes", () => {
  assert.equal(extractTokenFromResponse({ token: SAMPLE_TOKEN }), SAMPLE_TOKEN);
  assert.equal(extractTokenFromResponse({ sessionToken: SAMPLE_TOKEN }), SAMPLE_TOKEN);
  assert.equal(extractTokenFromResponse({ session: { token: SAMPLE_TOKEN } }), SAMPLE_TOKEN);
  assert.equal(
    extractTokenFromResponse({ url: `https://holosol.xyz/s/${SAMPLE_TOKEN}` }),
    SAMPLE_TOKEN
  );
  assert.equal(
    extractTokenFromResponse({
      urls: { solana: `https://holosol.xyz/s/${SAMPLE_TOKEN}` }
    }),
    SAMPLE_TOKEN
  );
  assert.throws(() => extractTokenFromResponse({ ok: true }), /Could not extract/);
});

test("Zero-SDK /x402/claim + replay rejection + /s/<token> RPC against mock server", async () => {
  const mock = await startMockHolosolServer();
  try {
    const claimedSol = await claimSession({
      chain: "solana",
      txHash: VALID_SOL_SIG,
      baseUrl: mock.baseUrl
    });
    assert.equal(claimedSol.token, SAMPLE_TOKEN);
    assert.equal(claimedSol.credits, 20000);
    assert.equal(claimedSol.urls.solana, `${mock.baseUrl}/s/${SAMPLE_TOKEN}`);
    assert.equal(claimedSol.urls.base, `${mock.baseUrl}/s/${SAMPLE_TOKEN}/evm/base`);

    // Replay must fail with HTTP 409
    await assert.rejects(
      () =>
        claimSession({
          chain: "solana",
          txHash: VALID_SOL_SIG,
          baseUrl: mock.baseUrl
        }),
      /HTTP 409/
    );

    // EVM claim on Robinhood (alias 4663)
    const claimedRh = await claimSession({
      chain: "4663",
      txHash: VALID_EVM_HASH,
      baseUrl: mock.baseUrl
    });
    assert.equal(claimedRh.activeChain, "robinhood");
    assert.equal(claimedRh.env.ETH_RPC_URL, `${mock.baseUrl}/s/${SAMPLE_TOKEN}/evm/robinhood`);

    // Plain session URL calls on Solana and EVM
    const solRpc = await callRpcX402({
      chain: "solana",
      method: "getSlot",
      baseUrl: mock.baseUrl,
      sessionToken: SAMPLE_TOKEN
    });
    assert.equal(solRpc.mode, "zero-sdk-session");
    assert.equal(solRpc.status, 200);
    assert.equal(solRpc.creditsRemaining, "19998");
    assert.equal(solRpc.body.result, 480900123);

    const evmRpc = await callRpcX402({
      chain: "robinhood",
      method: "eth_chainId",
      baseUrl: mock.baseUrl,
      sessionToken: SAMPLE_TOKEN
    });
    assert.equal(evmRpc.status, 200);
    assert.equal(evmRpc.body.result, "0x1237");
  } finally {
    await mock.close();
  }
});

test("x402 v2 quote, PAYMENT-REQUIRED header decoding, and 402 -> sign -> retry -> 200 flow", async () => {
  const mock = await startMockHolosolServer();
  try {
    const quote = await probeX402({
      chain: "solana",
      method: "getSlot",
      baseUrl: mock.baseUrl
    });
    assert.equal(quote.status, 402);
    assert.equal(quote.x402Version, 2);
    assert.equal(quote.withinNodeLimit, true);
    assert.equal(quote.acceptsCount, 2);
    assert.equal(
      quote.recommendedRail.extra.facilitator,
      "https://facilitator.payai.network"
    );

    // Without signer -> clean 402 challenge object
    const challenge = await callRpcX402({
      chain: "base",
      method: "eth_blockNumber",
      baseUrl: mock.baseUrl
    });
    assert.equal(challenge.mode, "x402-challenge");
    assert.equal(challenge.status, 402);

    // With signer callback -> retries with PAYMENT-SIGNATURE -> HTTP 200 + sessionToken
    const paid = await callRpcX402({
      chain: "solana",
      method: "getSlot",
      baseUrl: mock.baseUrl,
      paymentSigner: async (ctx) => {
        assert.equal(ctx.requirement.x402Version, 2);
        assert.equal(ctx.selectedRail.extra.feePayer, "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq");
        return Buffer.from(JSON.stringify({ x402Version: 2, payload: { tx: "mock" } })).toString(
          "base64"
        );
      }
    });
    assert.equal(paid.mode, "x402-v2-paid");
    assert.equal(paid.status, 200);
    assert.equal(paid.body.result, 480900999);
    assert.equal(paid.sessionToken, SAMPLE_TOKEN);
    assert.equal(paid.paymentResponse.creditsCharged, 2);

    // CLI subprocess with --payment-cmd (async spawn so parent mock server event loop stays active)
    const cli = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          CLI_PATH,
          "x402-rpc",
          "base",
          "eth_blockNumber",
          "[]",
          "--base-url",
          mock.baseUrl,
          "--force-x402",
          "--payment-cmd",
          "node -e \"console.log(Buffer.from(JSON.stringify({x402Version:2})).toString('base64'))\""
        ],
        { stdio: ["ignore", "pipe", "pipe"] }
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
    });
    assert.equal(cli.status, 0, cli.stderr);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.mode, "x402-v2-paid");
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.result, "0x123456");
  } finally {
    await mock.close();
  }
});

test("header parsing helpers handle base64 and facilitator preference", () => {
  const raw = { x402Version: 2, accepts: [] };
  const b64 = Buffer.from(JSON.stringify(raw)).toString("base64");
  const parsed = parsePaymentRequiredHeader(b64);
  assert.equal(parsed.withinNodeLimit, true);
  assert.equal(parsed.decoded.x402Version, 2);

  const resp = decodePaymentResponseHeader(
    Buffer.from(JSON.stringify({ sessionToken: SAMPLE_TOKEN })).toString("base64")
  );
  assert.equal(resp.sessionToken, SAMPLE_TOKEN);

  const preferred = selectPreferredAccept(
    [
      { scheme: "exact", network: "eip155:1", extra: { facilitator: "https://x402.dexter.cash" } },
      {
        scheme: "exact",
        network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        extra: { feePayer: "abc", facilitator: "https://facilitator.kobaru.io" }
      }
    ],
    "dexter"
  );
  assert.equal(preferred.network, "eip155:1");
});

test("live read-only smoke test against https://holosol.xyz (free probes + x402 v2 quote)", async () => {
  if (process.env.HOLOSOL_SKIP_LIVE === "1") return;

  const solProbe = await probeFreeEndpoints({ chain: "solana" });
  assert.equal(solProbe.length, 1);
  assert.equal(solProbe[0].status, 200);
  assert.equal(solProbe[0].ok, true);

  const rhProbe = await probeFreeEndpoints({ chain: "robinhood" });
  assert.equal(rhProbe[0].status, 200);
  assert.equal(rhProbe[0].result, "0x1237");

  const quote = await probeX402({ chain: "base", method: "eth_blockNumber" });
  assert.equal(quote.status, 402);
  assert.equal(quote.x402Version, 2);
  assert.equal(quote.withinNodeLimit, true);
  assert.ok(quote.acceptsCount >= 5, `expected >=5 rails, got ${quote.acceptsCount}`);
});
