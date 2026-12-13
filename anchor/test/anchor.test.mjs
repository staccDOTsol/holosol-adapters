import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  HEADER_HOLOSOL_CREDITS_REMAINING,
  HEADER_HOLOSOL_SESSION,
  HEADER_HOLOSOL_TRIAL_REMAINING,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  HOLOSOL_CHAINS,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_DISCOVERY_MEMO,
  HOLOSOL_EVM_CHAINS,
  HOLOSOL_FACILITATORS,
  HOLOSOL_RPC_URL,
  HOLOSOL_TREASURY,
  HOLOSOL_UPSTREAM_URL,
  SOLANA_MAINNET_CAIP2,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  USDC_SOLANA_MINT,
  USDG_SOLANA_MINT,
  USDT_SOLANA_MINT,
  X402_VERSION,
  base58Decode,
  base58Encode,
  buildAllSessionUrls,
  buildHolosolSessionUrl,
  buildSignedX402SolanaTransaction,
  claimAndCreateHolosolAnchorProvider,
  claimHolosolSession,
  createAnchorWalletFromKeypair,
  createHolosolAnchorProvider,
  createHolosolAnchorProviderAsync,
  createHolosolAnchorProviderFromToml,
  createHolosolConnectionConfig,
  createHolosolFetch,
  createKeypairFromSecretBytes,
  decodeBase64Json,
  deriveAssociatedTokenAddress,
  encodeBase64Json,
  generateAnchorTomlSnippet,
  getHolosolEvmUrl,
  getHolosolRpcUrl,
  loadSolanaKeypairFile,
  loadSolanaKeypairFromString,
  parseAnchorToml,
  parseHolosolSessionUrl,
  patchAnchorTomlProvider,
  redactSecrets,
  resolveAnchorEnv,
  resolveHolosolChain,
  writeAnchorTomlProvider,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../bin/holosol-anchor.mjs");

// Deterministic test seed (never a real wallet).
const TEST_SEED_32 = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 13) & 0xff);
const TEST_BLOCKHASH = base58Encode(Uint8Array.from({ length: 32 }, (_, i) => (i + 1) & 0xff));
const FAKE_SOL_TX_SIG = "5".repeat(88);
const FAKE_EVM_TX_HASH = "0x" + "ab".repeat(32);

function makePaymentRequiredHeader({
  facilitator = "payai",
  amount = "100",
  resourceUrl = HOLOSOL_RPC_URL,
  includeBazaar = true,
} = {}) {
  const fac = HOLOSOL_FACILITATORS[facilitator];
  const payload = {
    x402Version: X402_VERSION,
    resource: {
      url: resourceUrl,
      description: "Holosol SuperRPC",
      mimeType: "application/json",
    },
    accepts: [
      {
        scheme: "exact",
        network: SOLANA_MAINNET_CAIP2,
        amount,
        asset: USDC_SOLANA_MINT,
        payTo: HOLOSOL_TREASURY.solana.owner,
        maxTimeoutSeconds: 60,
        extra: {
          feePayer: fac.feePayer,
          facilitator: fac.url,
          symbol: "USDC",
          decimals: 6,
          credits: 2,
        },
      },
    ],
    ...(includeBazaar
      ? {
          extensions: {
            bazaar: {
              info: { input: { method: "POST" }, output: { format: "jsonrpc" } },
              schema: { type: "object" },
            },
          },
        }
      : {}),
  };
  return { payload, header: encodeBase64Json(payload) };
}

test("1. All 14 chains registry, aliases, direct x402 URLs, and Zero-SDK /s/<token> URLs", () => {
  assert.equal(HOLOSOL_CHAIN_SLUGS.length, 14);
  assert.equal(Object.keys(HOLOSOL_EVM_CHAINS).length, 13);
  assert.equal(getHolosolRpcUrl("solana"), "https://holosol.xyz/rpc");
  assert.equal(getHolosolRpcUrl("sol"), "https://holosol.xyz/rpc");
  assert.equal(getHolosolRpcUrl("base"), "https://holosol.xyz/evm/base");
  assert.equal(getHolosolEvmUrl("4663"), "https://holosol.xyz/evm/robinhood");
  assert.equal(getHolosolEvmUrl("eip155:42161"), "https://holosol.xyz/evm/arbitrum");
  assert.equal(resolveHolosolChain("99901")?.slug, "elysium");

  const tok = "hs_test_session_abc123";
  const all = buildAllSessionUrls(tok);
  assert.equal(Object.keys(all).length, 14);
  assert.equal(all.solana, `https://holosol.xyz/s/${tok}`);
  assert.equal(all.base, `https://holosol.xyz/s/${tok}/evm/base`);
  assert.equal(all.robinhood, `https://holosol.xyz/s/${tok}/evm/robinhood`);

  const parsedSol = parseHolosolSessionUrl(all.solana);
  assert.deepEqual(parsedSol, {
    baseUrl: "https://holosol.xyz",
    token: tok,
    chain: "solana",
    family: "solana",
    url: all.solana,
  });

  const parsedEvm = parseHolosolSessionUrl(`https://holosol.xyz/s/${tok}/evm/4663`);
  assert.equal(parsedEvm?.chain, "robinhood");
  assert.equal(parsedEvm?.token, tok);

  assert.throws(() => buildHolosolSessionUrl("../evil", "solana"), /Invalid Holosol session token/);
  assert.throws(() => getHolosolEvmUrl("solana"), /Unknown Holosol EVM chain/);
});

test("2. Mainnet treasury ATA derivation matches SPL Token (USDC/USDT) & Token-2022 (USDG) + Ed25519 v0 tx signing", () => {
  const owner = HOLOSOL_TREASURY.solana.owner;
  assert.equal(
    deriveAssociatedTokenAddress(owner, USDC_SOLANA_MINT, SPL_TOKEN_PROGRAM_ID),
    HOLOSOL_TREASURY.solana.usdcAta
  );
  assert.equal(
    deriveAssociatedTokenAddress(owner, USDT_SOLANA_MINT, SPL_TOKEN_PROGRAM_ID),
    HOLOSOL_TREASURY.solana.usdtAta
  );
  assert.equal(
    deriveAssociatedTokenAddress(owner, USDG_SOLANA_MINT, TOKEN_2022_PROGRAM_ID),
    HOLOSOL_TREASURY.solana.usdgAta
  );

  // Keypair round-trip across raw seed, JSON array, base58, and file
  const kp = createKeypairFromSecretBytes(TEST_SEED_32);
  const kpFromJson = loadSolanaKeypairFromString(JSON.stringify(Array.from(TEST_SEED_32)));
  const kpFromB58 = loadSolanaKeypairFromString(base58Encode(TEST_SEED_32));
  assert.equal(kp.publicKey, kpFromJson.publicKey);
  assert.equal(kp.publicKey, kpFromB58.publicKey);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "holosol-anchor-kp-"));
  try {
    const kpFile = path.join(tmpDir, "id.json");
    fs.writeFileSync(kpFile, JSON.stringify(Array.from(TEST_SEED_32)));
    assert.equal(loadSolanaKeypairFile(kpFile).publicKey, kp.publicKey);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Build signed v0 tx with PayAI feePayer (0-SOL gas) and verify Ed25519 signature cryptographically
  const built = buildSignedX402SolanaTransaction({
    payerKeypair: kp,
    feePayer: HOLOSOL_FACILITATORS.payai.feePayer,
    payTo: owner,
    amountAtomic: 100n,
    recentBlockhash: TEST_BLOCKHASH,
    includeMemo: true,
    memoText: HOLOSOL_DISCOVERY_MEMO,
  });

  assert.equal(built.numRequiredSignatures, 2);
  assert.equal(built.accountKeys[0], HOLOSOL_FACILITATORS.payai.feePayer);
  assert.equal(built.accountKeys[1], kp.publicKey);

  const txBytes = built.txBytes;
  assert.equal(txBytes[0], 2); // shortvec numSignatures = 2
  const feePayerSig = txBytes.subarray(1, 65);
  const payerSig = txBytes.subarray(65, 129);
  const messageBytes = txBytes.subarray(129);
  assert.ok(feePayerSig.every((b) => b === 0), "feePayer signature slot must be zeroed for facilitator co-sign");
  assert.equal(messageBytes[0], 0x80, "v0 message prefix byte must be 0x80");

  // Verify payer Ed25519 signature via Node built-in crypto.verify
  const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
  const pubKeyObj = crypto.createPublicKey({
    key: Buffer.concat([spkiPrefix, Buffer.from(kp.publicKeyBytes)]),
    format: "der",
    type: "spki",
  });
  const ok = crypto.verify(null, Buffer.from(messageBytes), pubKeyObj, Buffer.from(payerSig));
  assert.equal(ok, true, "Ed25519 signature over v0 message must verify");
});

test("3. Zero-SDK /x402/claim across Solana and EVM chains + replay 409 + validation + redaction", async () => {
  const claimed = new Set();
  const mockFetch = async (url, init) => {
    assert.equal(url, "https://holosol.xyz/x402/claim");
    assert.equal(init.method, "POST");
    const body = JSON.parse(init.body);
    const key = `${body.chain}:${body.txHash || body.txSig}`;
    if (claimed.has(key)) {
      return new Response(JSON.stringify({ error: "Transaction already claimed" }), { status: 409 });
    }
    claimed.add(key);
    return new Response(
      JSON.stringify({
        token: "hs_live_universal_987654",
        sessionUrl: "https://holosol.xyz/s/hs_live_universal_987654",
        credits: 20000,
        usdValue: 1.0,
        asset: body.chain === "solana" ? "USDC" : "ETH",
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  // Solana claim
  const solClaim = await claimHolosolSession({
    chain: "solana",
    txSig: FAKE_SOL_TX_SIG,
    fetchFn: mockFetch,
  });
  assert.equal(solClaim.token, "hs_live_universal_987654");
  assert.equal(solClaim.solanaUrl, "https://holosol.xyz/s/hs_live_universal_987654");
  assert.equal(solClaim.evmSessionUrls.base, "https://holosol.xyz/s/hs_live_universal_987654/evm/base");
  assert.equal(Object.keys(solClaim.evmSessionUrls).length, 13);
  assert.equal(solClaim.credits, 20000);

  // Replay protection 409
  await assert.rejects(
    () => claimHolosolSession({ chain: "solana", txSig: FAKE_SOL_TX_SIG, fetchFn: mockFetch }),
    (err) => err.status === 409 && err.code === "ALREADY_CLAIMED"
  );

  // EVM claim (Robinhood chain via numeric alias 4663)
  const evmClaim = await claimHolosolSession({
    chain: "4663",
    txHash: FAKE_EVM_TX_HASH,
    fetchFn: mockFetch,
  });
  assert.equal(evmClaim.chain, "robinhood");
  assert.equal(evmClaim.chainUrl, "https://holosol.xyz/s/hs_live_universal_987654/evm/robinhood");

  // Input validation
  await assert.rejects(() => claimHolosolSession({ chain: "../etc", txSig: FAKE_SOL_TX_SIG, fetchFn: mockFetch }));
  await assert.rejects(() => claimHolosolSession({ chain: "base", txHash: "0xzz", fetchFn: mockFetch }));
  await assert.rejects(() => claimHolosolSession({ chain: "solana", txSig: "short", fetchFn: mockFetch }));

  // Secret redaction
  const redacted = redactSecrets(
    `Failed https://holosol.xyz/s/hs_secret_123456 Bearer tok_supersecret99 ${FAKE_SOL_TX_SIG}`
  );
  assert.ok(!redacted.includes("hs_secret_123456"));
  assert.ok(!redacted.includes("tok_supersecret99"));
  assert.ok(!redacted.includes(FAKE_SOL_TX_SIG));
});

test("4. Anchor.toml parser, idempotent patcher (Zero-SDK /s/<token>, x402, proxy), file write, and env precedence", () => {
  const sampleToml = `# My Anchor project
[toolchain]
anchor_version = "0.30.1"

[programs.mainnet]
my_program = "11111111111111111111111111111111"

[provider]
cluster = "localnet" # old cluster
wallet = "~/.config/solana/id.json"

[scripts]
test = "yarn run ts-mocha -p ./tsconfig.json tests/**/*.ts"
`;

  // Patch to Zero-SDK /s/<token>
  const patchedSession = patchAnchorTomlProvider(sampleToml, {
    sessionToken: "hs_anchor_tok_42",
  });
  assert.equal(patchedSession.createdSection, false);
  assert.equal(patchedSession.cluster, "https://holosol.xyz/s/hs_anchor_tok_42");
  assert.ok(patchedSession.toml.includes("# My Anchor project"), "preserves top comments");
  assert.ok(patchedSession.toml.includes('my_program = "11111111111111111111111111111111"'), "preserves programs");
  assert.ok(patchedSession.toml.includes('[scripts]'), "preserves scripts section");

  const parsed = parseAnchorToml(patchedSession.toml);
  assert.equal(parsed.provider.cluster, "https://holosol.xyz/s/hs_anchor_tok_42");
  assert.equal(parsed.provider.isHolosolSessionUrl, true);
  assert.equal(parsed.provider.sessionToken, "hs_anchor_tok_42");
  assert.equal(parsed.provider.wallet, "~/.config/solana/id.json");

  // Patch to x402 direct and local proxy modes
  const patchedX402 = patchAnchorTomlProvider(sampleToml, { mode: "x402" });
  assert.equal(parseAnchorToml(patchedX402.toml).provider.isHolosolX402Url, true);

  const patchedProxy = patchAnchorTomlProvider(sampleToml, { mode: "proxy", wallet: "~/custom.json" });
  const parsedProxy = parseAnchorToml(patchedProxy.toml);
  assert.equal(parsedProxy.provider.isLocalProxyUrl, true);
  assert.equal(parsedProxy.provider.wallet, "~/custom.json");

  // Creates [provider] section when missing
  const created = patchAnchorTomlProvider('[programs.localnet]\nfoo = "11111111111111111111111111111111"\n', {
    sessionToken: "hs_new_999999",
    wallet: "~/.config/solana/id.json",
  });
  assert.equal(created.createdSection, true);
  assert.equal(parseAnchorToml(created.toml).provider.sessionToken, "hs_new_999999");

  // Snippet with all 13 EVM companion env vars
  const snip = generateAnchorTomlSnippet({ sessionToken: "hs_multi_123456", includeEvmEnv: true });
  assert.equal(snip.mode, "zero-sdk-session");
  assert.equal(Object.keys(snip.evmUrls).length, 13);
  assert.ok(snip.env.includes("HOLOSOL_BASE_RPC_URL=https://holosol.xyz/s/hs_multi_123456/evm/base"));
  assert.ok(snip.env.includes("HOLOSOL_ROBINHOOD_RPC_URL=https://holosol.xyz/s/hs_multi_123456/evm/robinhood"));

  // File write + resolveAnchorEnv precedence
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "holosol-anchor-toml-"));
  try {
    const tomlPath = path.join(tmpDir, "Anchor.toml");
    writeAnchorTomlProvider(tomlPath, {
      sessionToken: "hs_disk_tok_777",
      wallet: "~/.config/solana/id.json",
    });

    const fromDisk = resolveAnchorEnv({ env: {}, anchorTomlPath: tomlPath });
    assert.equal(fromDisk.source, "Anchor.toml");
    assert.equal(fromDisk.mode, "zero-sdk-session");
    assert.equal(fromDisk.sessionToken, "hs_disk_tok_777");

    const fromEnvToken = resolveAnchorEnv({
      env: { HOLOSOL_SESSION_TOKEN: "hs_env_override_888" },
      anchorTomlPath: tomlPath,
    });
    assert.equal(fromEnvToken.source, "env:HOLOSOL_SESSION_TOKEN");
    assert.equal(fromEnvToken.rpcUrl, "https://holosol.xyz/s/hs_env_override_888");

    const fromAnchorEnv = resolveAnchorEnv({
      env: { ANCHOR_PROVIDER_URL: "https://holosol.xyz/s/hs_anchor_env_999" },
      anchorTomlPath: tomlPath,
    });
    assert.equal(fromAnchorEnv.source, "env:ANCHOR_PROVIDER_URL");
    assert.equal(fromAnchorEnv.sessionToken, "hs_anchor_env_999");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("5. createHolosolFetch x402 v2 flow (402 -> PayAI/Kobaru signing -> Bazaar echo -> Memo -> Session cache -> maxPaymentUsd)", async () => {
  const kp = createKeypairFromSecretBytes(TEST_SEED_32);
  let calls = 0;
  let capturedPaymentPayload = null;
  let quoteSeen = null;
  let payRespSeen = null;

  const mockBaseFetch = async (url, init) => {
    calls++;
    const h = new Headers(init.headers);
    if (h.get(HEADER_HOLOSOL_SESSION) === "hk_cached_session_xyz") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480900001 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          [HEADER_HOLOSOL_CREDITS_REMAINING]: "198",
        },
      });
    }
    const sig = h.get(HEADER_PAYMENT_SIGNATURE);
    if (!sig) {
      const { header } = makePaymentRequiredHeader({ facilitator: "payai", amount: "100", resourceUrl: url });
      return new Response(JSON.stringify({ error: "Payment Required" }), {
        status: 402,
        headers: { [HEADER_PAYMENT_REQUIRED]: header },
      });
    }
    capturedPaymentPayload = decodeBase64Json(sig);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 480900000 }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        [HEADER_HOLOSOL_SESSION]: "hk_cached_session_xyz",
        [HEADER_PAYMENT_RESPONSE]: encodeBase64Json({ success: true, sessionToken: "hk_cached_session_xyz" }),
        [HEADER_HOLOSOL_CREDITS_REMAINING]: "200",
      },
    });
  };

  const hFetch = createHolosolFetch({
    payerKeypair: kp,
    facilitator: "payai",
    recentBlockhash: TEST_BLOCKHASH,
    baseFetch: mockBaseFetch,
    onQuote: (q) => {
      quoteSeen = q;
    },
    onPaymentResponse: (r) => {
      payRespSeen = r;
    },
  });

  // First call: 402 -> sign -> 200 + session cached
  const r1 = await hFetch(HOLOSOL_RPC_URL, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }),
  });
  assert.equal(r1.status, 200);
  assert.equal((await r1.json()).result, 480900000);
  assert.equal(calls, 2);
  assert.equal(quoteSeen.facilitator, "payai");
  assert.equal(quoteSeen.zeroSolGas, true);
  assert.equal(quoteSeen.memoIncluded, true);
  assert.equal(quoteSeen.bazaarPresent, true);
  assert.equal(capturedPaymentPayload.x402Version, 2);
  assert.ok(capturedPaymentPayload.extensions?.bazaar, "Bazaar extension must be echoed");
  assert.equal(payRespSeen.success, true);
  assert.equal(hFetch.getSessionTokenPresent(), true);
  assert.equal(hFetch.getCreditsRemaining(), 200);

  // Second call reuses cached X-Holosol-Session with zero 402 roundtrip
  const r2 = await hFetch(HOLOSOL_RPC_URL, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getSlot", params: [] }),
  });
  assert.equal(r2.status, 200);
  assert.equal(calls, 3);
  assert.equal(hFetch.getCreditsRemaining(), 198);

  // Kobaru facilitator omits SPL Memo
  let kobaruQuote = null;
  const kobaruFetch = createHolosolFetch({
    payerKeypair: kp,
    facilitator: "kobaru",
    simulateOnly: true,
    baseFetch: async () =>
      new Response("{}", {
        status: 402,
        headers: { [HEADER_PAYMENT_REQUIRED]: makePaymentRequiredHeader({ facilitator: "kobaru" }).header },
      }),
    onQuote: (q) => {
      kobaruQuote = q;
    },
  });
  const simResp = await kobaruFetch(HOLOSOL_RPC_URL, { method: "POST", body: "{}" });
  assert.equal(simResp.status, 402);
  assert.equal(simResp.headers.get("x-holosol-simulate-only"), "true");
  assert.equal(kobaruQuote.facilitator, "kobaru");
  assert.equal(kobaruQuote.memoIncluded, false);

  // maxPaymentUsd guard rejects over-cap quotes
  const cappedFetch = createHolosolFetch({
    payerKeypair: kp,
    maxPaymentUsd: 0.001,
    recentBlockhash: TEST_BLOCKHASH,
    baseFetch: async () =>
      new Response("{}", {
        status: 402,
        headers: { [HEADER_PAYMENT_REQUIRED]: makePaymentRequiredHeader({ amount: "50000" }).header },
      }),
  });
  await assert.rejects(() => cappedFetch(HOLOSOL_RPC_URL, { method: "POST", body: "{}" }), /exceeds maxPaymentUsd/);
});

test("6. Zero-SDK /s/<token> session mode + automatic failover to x402 v2 when session credits hit 0", async () => {
  const kp = createKeypairFromSecretBytes(TEST_SEED_32);
  let sessionCredits = 1;
  let exhaustedEvents = 0;
  const urlsHit = [];

  const mockBaseFetch = async (url, init) => {
    urlsHit.push(String(url));
    const h = new Headers(init.headers);
    if (String(url).includes("/s/hs_low_balance_123")) {
      if (sessionCredits > 0) {
        sessionCredits--;
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 12345 }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            [HEADER_HOLOSOL_CREDITS_REMAINING]: String(sessionCredits),
          },
        });
      }
      const { header } = makePaymentRequiredHeader({ facilitator: "payai", amount: "100" });
      return new Response(JSON.stringify({ error: "Session credits exhausted" }), {
        status: 402,
        headers: { [HEADER_PAYMENT_REQUIRED]: header },
      });
    }
    if (String(url) === HOLOSOL_RPC_URL && h.get(HEADER_PAYMENT_SIGNATURE)) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, result: 12346 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          [HEADER_HOLOSOL_SESSION]: "hk_failover_session_999",
          [HEADER_HOLOSOL_CREDITS_REMAINING]: "50",
        },
      });
    }
    return new Response("unexpected", { status: 500 });
  };

  const hFetch = createHolosolFetch({
    sessionToken: "hs_low_balance_123",
    payerKeypair: kp,
    recentBlockhash: TEST_BLOCKHASH,
    baseFetch: mockBaseFetch,
    onSessionExhausted: () => {
      exhaustedEvents++;
    },
  });

  // Call 1 succeeds on plain /s/<token> URL
  const r1 = await hFetch("https://holosol.xyz/s/hs_low_balance_123", { method: "POST", body: "{}" });
  assert.equal((await r1.json()).result, 12345);
  assert.equal(hFetch.getCreditsRemaining(), 0);
  assert.equal(hFetch.getLastMode(), "zero-sdk-session");

  // Call 2 hits 402 on exhausted /s/<token>, automatically fails over to https://holosol.xyz/rpc with x402 v2!
  const r2 = await hFetch("https://holosol.xyz/s/hs_low_balance_123", { method: "POST", body: "{}" });
  assert.equal((await r2.json()).result, 12346);
  assert.equal(exhaustedEvents, 1);
  assert.equal(hFetch.getLastMode(), "x402-v2");
  assert.equal(hFetch.getCreditsRemaining(), 50);
  assert.equal(urlsHit[urlsHit.length - 1], HOLOSOL_RPC_URL);
});

test("7. createHolosolAnchorProvider: standalone, Anchor wallet.payer extraction, injected AnchorProviderClass/ConnectionClass, multi-chain EVM, and claimAndCreate", async () => {
  const kp = createKeypairFromSecretBytes(TEST_SEED_32);
  const rpcCalls = [];

  const mockBaseFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    rpcCalls.push({ url: String(url), method: body.method ?? "claim" });

    if (String(url).endsWith("/x402/claim")) {
      return new Response(
        JSON.stringify({
          token: "hs_claimed_anchor_001",
          sessionUrl: "https://holosol.xyz/s/hs_claimed_anchor_001",
          credits: 50000,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (String(url).includes("/evm/base")) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: "0x2105" }), {
        status: 200,
        headers: { "content-type": "application/json", [HEADER_HOLOSOL_CREDITS_REMAINING]: "49999" },
      });
    }

    switch (body.method) {
      case "getLatestBlockhash":
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { value: { blockhash: TEST_BLOCKHASH, lastValidBlockHeight: 999 } },
          }),
          { status: 200, headers: { "content-type": "application/json", [HEADER_HOLOSOL_TRIAL_REMAINING]: "4" } }
        );
      case "sendTransaction":
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: FAKE_SOL_TX_SIG }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      case "getSignatureStatuses":
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { context: { slot: 100 }, value: [{ err: null, confirmationStatus: "confirmed" }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      case "simulateTransaction":
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { value: { err: null, unitsConsumed: 5000 } } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      case "getMultipleAccounts":
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { value: body.params[0].map(() => ({ lamports: 1000, data: ["", "base64"] })) },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      default:
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: "ok" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
    }
  };

  // A. Injected @solana/web3.js Connection & @coral-xyz/anchor AnchorProvider classes + Anchor NodeWallet payer auto-extraction
  let constructedConnectionArgs = null;
  let constructedProviderArgs = null;
  class FakeConnection {
    constructor(endpoint, config) {
      this.rpcEndpoint = endpoint;
      this.config = config;
      constructedConnectionArgs = { endpoint, config };
    }
  }
  class FakeAnchorProvider {
    constructor(connection, wallet, opts) {
      this.connection = connection;
      this.wallet = wallet;
      this.opts = opts;
      constructedProviderArgs = { connection, wallet, opts };
    }
  }

  const anchorLikeWallet = {
    publicKey: { toBase58: () => kp.publicKey },
    payer: { secretKey: TEST_SEED_32 },
    signTransaction: async (tx) => tx,
    signAllTransactions: async (txs) => txs,
  };

  const injected = createHolosolAnchorProvider({
    ConnectionClass: FakeConnection,
    AnchorProviderClass: FakeAnchorProvider,
    wallet: anchorLikeWallet,
    commitment: "finalized",
    baseFetch: mockBaseFetch,
    useEnv: false,
  });

  assert.ok(injected instanceof FakeAnchorProvider);
  assert.ok(injected.connection instanceof FakeConnection);
  assert.equal(constructedConnectionArgs.endpoint, HOLOSOL_RPC_URL);
  assert.equal(constructedConnectionArgs.config.commitment, "finalized");
  assert.equal(typeof constructedConnectionArgs.config.fetch, "function");
  assert.equal(injected.holosol.hasX402Signer(), true, "must auto-extract x402 signer from wallet.payer.secretKey");
  assert.equal(constructedProviderArgs.opts.commitment, "finalized");

  // B. Standalone Anchor-compatible provider (sendAndConfirm, sendAll, simulate, 500-key getMultipleAccountsInfo)
  const standalone = createHolosolAnchorProvider({
    sessionToken: "hs_standalone_555",
    payerKeypair: kp,
    baseFetch: mockBaseFetch,
    useEnv: false,
  });
  assert.equal(standalone.holosol.mode, "zero-sdk-session");
  assert.equal(standalone.connection.rpcEndpoint, "https://holosol.xyz/s/hs_standalone_555");
  assert.equal(standalone.publicKey.toBase58(), kp.publicKey);
  assert.ok(!standalone.holosol.safeEndpoint.includes("hs_standalone_555"));

  const fakeTx = {
    recentBlockhash: null,
    feePayer: null,
    serialize: () => new Uint8Array([1, 2, 3, 4]),
  };
  const sig = await standalone.sendAndConfirm(fakeTx);
  assert.equal(sig, FAKE_SOL_TX_SIG);
  assert.equal(fakeTx.recentBlockhash, TEST_BLOCKHASH);
  assert.equal(standalone.holosol.getTrialRemaining(), 4);

  const sigs = await standalone.sendAll([
    { tx: { serialize: () => new Uint8Array([9, 8]) } },
    { tx: { serialize: () => new Uint8Array([7, 6]) } },
  ]);
  assert.deepEqual(sigs, [FAKE_SOL_TX_SIG, FAKE_SOL_TX_SIG]);

  const sim = await standalone.simulate({ serialize: () => new Uint8Array([5, 5]) });
  assert.equal(sim.value.unitsConsumed, 5000);

  // Uncapped getMultipleAccounts (500 keys in 1 call)
  const manyKeys = Array.from({ length: 500 }, () => kp.publicKey);
  const accounts = await standalone.connection.getMultipleAccountsInfo(manyKeys);
  assert.equal(accounts.length, 500);

  // C. Multi-chain EVM client sharing the same session token
  const baseClient = standalone.holosol.createEvmRpcClient("base");
  assert.equal(baseClient.getUrl(), "https://holosol.xyz/s/hs_standalone_555/evm/base");
  const baseChainId = await baseClient.request("eth_chainId");
  assert.equal(baseChainId, "0x2105");
  assert.equal(standalone.holosol.getRpcUrl("robinhood"), "https://holosol.xyz/s/hs_standalone_555/evm/robinhood");

  // D. One-call claimAndCreateHolosolAnchorProvider + write Anchor.toml + createHolosolAnchorProviderFromToml
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "holosol-anchor-claim-"));
  try {
    const tomlPath = path.join(tmpDir, "Anchor.toml");
    const { provider: claimedProvider, claim, toml } = await claimAndCreateHolosolAnchorProvider({
      chain: "solana",
      txSig: FAKE_SOL_TX_SIG,
      writeAnchorTomlPath: tomlPath,
      tomlWallet: "~/.config/solana/id.json",
      baseFetch: mockBaseFetch,
      useEnv: false,
    });
    assert.equal(claim.token, "hs_claimed_anchor_001");
    assert.equal(toml.cluster, "https://holosol.xyz/s/hs_claimed_anchor_001");
    assert.equal(claimedProvider.connection.rpcEndpoint, "https://holosol.xyz/s/hs_claimed_anchor_001");

    const loadedFromToml = createHolosolAnchorProviderFromToml(tomlPath, {
      env: {},
      loadWalletFromEnv: false,
      baseFetch: mockBaseFetch,
    });
    assert.equal(loadedFromToml.connection.rpcEndpoint, "https://holosol.xyz/s/hs_claimed_anchor_001");
    assert.equal(loadedFromToml.holosol.source, "Anchor.toml");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // E. Async factory works seamlessly even when optional peer deps are not installed
  const asyncProvider = await createHolosolAnchorProviderAsync({
    sessionToken: "hs_async_123456",
    useEnv: false,
  });
  assert.equal(asyncProvider.connection.rpcEndpoint, "https://holosol.xyz/s/hs_async_123456");

  // F. createHolosolConnectionConfig helper
  const connCfg = createHolosolConnectionConfig({ commitment: "processed", sessionToken: "hs_cfg_123456" });
  assert.equal(connCfg.commitment, "processed");
  assert.equal(typeof connCfg.fetch, "function");
  assert.equal(connCfg.fetch.getSessionTokenPresent(), true);
});

test("8. CLI smoke tests (chains, patch-toml, inspect, snippet)", () => {
  const chainsJson = JSON.parse(execFileSync(process.execPath, [CLI_PATH, "chains"], { encoding: "utf8" }));
  assert.equal(chainsJson.count, 14);
  assert.equal(chainsJson.treasury.solana.owner, HOLOSOL_TREASURY.solana.owner);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "holosol-anchor-cli-"));
  try {
    const tomlPath = path.join(tmpDir, "Anchor.toml");
    const patchOut = JSON.parse(
      execFileSync(
        process.execPath,
        [CLI_PATH, "patch-toml", "--file", tomlPath, "--token", "hs_cli_secret_tok99", "--wallet", "~/.config/solana/id.json"],
        { encoding: "utf8" }
      )
    );
    assert.equal(patchOut.cluster, "https://holosol.xyz/s/[REDACTED_SESSION]");
    assert.equal(patchOut.createdSection, true);

    const inspectOut = JSON.parse(
      execFileSync(process.execPath, [CLI_PATH, "inspect", "--file", tomlPath], { encoding: "utf8" })
    );
    assert.equal(inspectOut.provider.isHolosolSessionUrl, true);
    assert.ok(!inspectOut.provider.cluster.includes("hs_cli_secret_tok99"), "CLI inspect must redact session token");

    const snipOut = execFileSync(
      process.execPath,
      [CLI_PATH, "snippet", "--token", "hs_snip_123456", "--evm"],
      { encoding: "utf8" }
    );
    assert.ok(snipOut.includes("ANCHOR_PROVIDER_URL=https://holosol.xyz/s/hs_snip_123456"));
    assert.ok(snipOut.includes("HOLOSOL_ETHEREUM_RPC_URL=https://holosol.xyz/s/hs_snip_123456/evm/ethereum"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("9. Live non-destructive free-probe smoke test against https://holosol.xyz (Solana getHealth/getVersion + Base eth_chainId)", async (t) => {
  if (process.env.HOLOSOL_OFFLINE_TESTS === "1") {
    t.skip("HOLOSOL_OFFLINE_TESTS=1");
    return;
  }
  const provider = createHolosolAnchorProvider({ useEnv: false });
  const health = await provider.connection.getHealth();
  assert.equal(health, "ok");

  const version = await provider.connection.getVersion();
  assert.equal(typeof version["solana-core"], "string");

  const baseClient = provider.holosol.createEvmRpcClient("base");
  const chainId = await baseClient.request("eth_chainId");
  assert.equal(chainId, "0x2105");
});
