# `solana-agent-kit-holosol`

Drop-in plugin for [`sendaifun/solana-agent-kit`](https://github.com/sendaifun/solana-agent-kit) v2 exposing:

- **Holosol SuperRPC** (`https://holosol.xyz`): all **14 chains** (Solana Mainnet + 13 EVM chains including Robinhood Chain `4663`), **100x+ limits** (`10,000`-key `getMultipleAccounts`, `500k`-block `eth_getLogs`, `10k` `getSignaturesForAddress`, `5M` `getBlocks`, `500`-item JSON-RPC batches).
- **Dual Payment Support**:
  1. **Zero-SDK Plain-URL Sessions (`POST /x402/claim` -> `/s/<token>` & `/s/<token>/evm/<chain>`)**: convert any verified native gas or `USDC`/`USDT`/`USDG`/`NOFLOWERS` deposit across all 14 chains into a plain drop-in RPC URL.
  2. **x402 v2 Per-Call Auto-Payment**: automatic HTTP `402 PAYMENT-REQUIRED` parsing, `0 SOL` gas facilitator selection (`payai`, `kobaru`, `ultravioleta`), Bazaar echo, `PAYMENT-SIGNATURE` retry, and reusable `X-Holosol-Session` caching.
- **FTL v4.1.0 Atomic Composer** (`https://ftl.holosol.xyz`): mainnet atomic `lp-zap` (`ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`, `1 bp` fee) across **37 Solana LP DEXs** (`/api/composer/intent`, `/api/composer/yolo`, `/api/composer/tx/batch`, `/api/composer/learn/:programId`, `/api/venues/solana`).

Zero runtime dependencies. Auto-binds `zod` when installed in your `solana-agent-kit` workspace and falls back to a built-in Zod-compatible validator standalone.

## Install

```bash
git clone https://github.com/staccDOTsol/holosol-adapters.git
npm install ./holosol-adapters/solana-agent-kit-holosol
```

## Quickstart

```ts
import { SolanaAgentKit, KeypairWallet, createVercelAITools } from "solana-agent-kit";
import { Keypair } from "@solana/web3.js";
import { createHolosolPlugin } from "solana-agent-kit-holosol";

const wallet = new KeypairWallet(Keypair.fromSecretKey(secretKeyBytes));

const holosol = createHolosolPlugin({
  // Option A: Zero-SDK plain session token (or claim one at runtime via holosolClaimSession)
  sessionToken: process.env.HOLOSOL_SESSION_TOKEN,
  // Option B: x402 v2 per-call signer callback (0 SOL gas via PayAI/Kobaru/Ultravioleta)
  payHandler: async ({ buildEnvelope, selection }) =>
    buildEnvelope({ transaction: await signX402UsdcTx(selection) }),
  maxPaymentUsd: 0.05,
});

const agent = new SolanaAgentKit(wallet, "https://holosol.xyz/rpc", {}).use(holosol);

// 1. Claim a Zero-SDK plain URL from any on-chain deposit (all 14 chains supported)
const session = await agent.methods.holosolClaimSession({
  chain: "solana",
  txSig: "<confirmed-tx-signature>",
});
console.log(session.solanaUrl);          // https://holosol.xyz/s/<token>
console.log(session.evmUrls.robinhood);  // https://holosol.xyz/s/<token>/evm/robinhood

// 2. Fetch up to 10,000 Solana accounts in one call (100x standard limit)
const accounts = await agent.methods.holosolGetMultipleAccounts(pubkeysUpTo10k, {
  encoding: "base64",
});

// 3. Compile and mainnet-simulate an atomic FTL lp-zap v4 plan (ETZVHjJs..., 1 bp)
const plan = await agent.methods.ftlComposerIntent({
  intent: "zap 1 SOL into SOL/USDC LP on Meteora",
  execute: false, // safe default: simulate first, pass execute: true to sign/send
});

// 4. Expose all 10 actions to Vercel AI SDK / LangChain agents
const tools = createVercelAITools(agent, agent.actions);
```

## Supported Chains (14)

| Chain | Slug / Alias | CAIP-2 | x402 RPC Path | Zero-SDK Session Path |
| --- | --- | --- | --- | --- |
| Solana Mainnet | `solana` (`sol`) | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | `/rpc` | `/s/<token>` |
| Ethereum | `ethereum` (`eth`, `1`) | `eip155:1` | `/evm/ethereum` | `/s/<token>/evm/ethereum` |
| Base | `base` (`8453`) | `eip155:8453` | `/evm/base` | `/s/<token>/evm/base` |
| Arbitrum One | `arbitrum` (`arb`, `42161`) | `eip155:42161` | `/evm/arbitrum` | `/s/<token>/evm/arbitrum` |
| OP Mainnet | `optimism` (`op`, `10`) | `eip155:10` | `/evm/optimism` | `/s/<token>/evm/optimism` |
| Polygon PoS | `polygon` (`matic`, `137`) | `eip155:137` | `/evm/polygon` | `/s/<token>/evm/polygon` |
| Avalanche C-Chain | `avalanche` (`avax`, `43114`) | `eip155:43114` | `/evm/avalanche` | `/s/<token>/evm/avalanche` |
| BNB Chain | `bnb` (`bsc`, `56`) | `eip155:56` | `/evm/bnb` | `/s/<token>/evm/bnb` |
| Monad | `monad` (`143`) | `eip155:143` | `/evm/monad` | `/s/<token>/evm/monad` |
| Sei EVM | `sei` (`1329`) | `eip155:1329` | `/evm/sei` | `/s/<token>/evm/sei` |
| X Layer | `xlayer` (`196`) | `eip155:196` | `/evm/xlayer` | `/s/<token>/evm/xlayer` |
| HyperEVM | `hyperevm` (`999`) | `eip155:999` | `/evm/hyperevm` | `/s/<token>/evm/hyperevm` |
| Elysium | `elysium` (`99901`) | `eip155:99901` | `/evm/elysium` | `/s/<token>/evm/elysium` |
| Robinhood Chain | `robinhood` (`4663`) | `eip155:4663` | `/evm/robinhood` | `/s/<token>/evm/robinhood` |

## Exposed Actions (`agent.actions`)

| Action Name | Programmatic Method | Purpose |
| --- | --- | --- |
| `HOLOSOL_GET_MULTIPLE_ACCOUNTS` | `holosolGetMultipleAccounts(pubkeys, opts)` | 10,000-key Solana `getMultipleAccounts` (100x limit) |
| `HOLOSOL_CLAIM_SESSION` | `holosolClaimSession({ chain, txSig/txHash })` | Zero-SDK `POST /x402/claim` -> `/s/<token>` across all 14 chains |
| `HOLOSOL_RPC_CALL` | `holosolRpcCall({ chain, method, params/batch })` | Any JSON-RPC 2.0 call or 500-item batch on all 14 chains |
| `HOLOSOL_EVM_GET_LOGS_500K` | `holosolGetLogs500k({ chain, filter })` | 500k-block `eth_getLogs` across all 13 EVM chains |
| `HOLOSOL_GET_PRICING` | `holosolGetPricing()` | Live dynamic break-even pricing and treasuries |
| `FTL_LP_ZAP_INTENT` | `ftlComposerIntent({ intent, payer, execute })` | Natural-language atomic `lp-zap` v4 (`ETZVHjJs...`) compile + mainnet simulation |
| `FTL_LP_ZAP_YOLO` | `ftlComposerYolo({ intent, payer, execute })` | Greedy single-shot atomic `lp-zap` route |
| `FTL_LP_ZAP_BATCH` | `ftlComposerBatch({ payer, instructions, ... })` | Atomic multi-DEX batch with client-side `ETZVHjJs...` self-compose guard |
| `FTL_COMPOSER_LEARN` | `ftlComposerLearn(programId)` | Introspect any Solana program IDL & discriminators |
| `FTL_LIST_VENUES` | `ftlListVenues()` / `ftlComposerInfo()` | List all 37 indexed Solana LP DEXs and Composer v4.1.0 health |

## Safety Guardrails

- **No silent broadcasting**: FTL Composer actions compile and simulate on mainnet by default (`execute: false`). Execution requires `execute: true` AND `simulation.ok === true`, and honors `agent.config.signOnly`.
- **Self-composition blocked**: `ftlComposerBatch` rejects instructions targeting `ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ` client-side before sending any HTTP request.
- **Spend cap & secret redaction**: `maxPaymentUsd` caps per-call x402 v2 payments; `redactSecrets()` scrubs session tokens, Bearer tokens, API keys, and base58 secrets from surfaced errors and returned URLs.

## Running Unit Tests

```bash
node --test test/plugin.test.mjs
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
