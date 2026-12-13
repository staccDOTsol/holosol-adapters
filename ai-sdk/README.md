# `@holosol/ai-sdk`

Zero-dependency drop-in AI tool adapter for **Holosol SuperRPC** (`https://holosol.xyz`) and **FTL 37-DEX Solana LP Firehose** (`https://ftl.holosol.xyz`), built for both:

- **Vercel AI SDK (`ai` v4, v5, v6, v7)**: `generateText`, `streamText`
- **OpenAI Agents SDK (`@openai/agents`)**: `new Agent({ tools })`

## What `holosolTools()` Exposes

| Tool | Capability |
| --- | --- |
| `holosol_rpc` | JSON-RPC 2.0 across all **14 chains** (Solana Mainnet + 13 EVM chains incl. Robinhood `4663`), with automatic x402 v2 payment negotiation and Zero-SDK `/s/<token>` session routing |
| `holosol_get_multiple_accounts` | Solana **10k gMA** (`getMultipleAccounts` up to `10,000` pubkeys in 1 auto-chunked call, 100x standard 100-key limit) |
| `holosol_eth_get_logs` | EVM **500k `eth_getLogs`** across all 13 EVM chains (up to `500,000`-block span in 1 auto-split call, 50x standard 10k limit) |
| `holosol_claim_session` | Zero-SDK `POST /x402/claim` converting a Solana USDC/SOL transfer `txSig` into plain drop-in `/s/<token>` & `/s/<token>/evm/<chain>` URLs and activating the session |
| `holosol_ftl_feed` | Live **FTL 37-DEX** Solana LP firehose (`feed`, `venues`, `status`, `leaderboard`, `composer_health` for mainnet `lp-zap` v4 `ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`) |
| `holosol_chains_and_pricing` | 14-chain catalog with active endpoints, CAIP-2 IDs, uncapped limits, and optional live `/x402/pricing` |

## Supported Payment Modes (Both Supported Out of the Box)

1. **x402 v2 Per-Call Auto-Payment**: Pass a `signer` callback to `holosolTools({ signer })`. On HTTP `402`, the adapter decodes `PAYMENT-REQUIRED`, picks the best accepted option, invokes `signer`, echoes Bazaar extensions, retries with `PAYMENT-SIGNATURE`, parses `PAYMENT-RESPONSE`, and caches any returned `sessionToken`. Without a signer, paid calls cleanly return a structured 402 quote + Zero-SDK top-up instructions instead of crashing the agent.
2. **Zero-SDK Plain-URL Sessions (`/x402/claim` -> `/s/<token>`)**: Pass `sessionToken` (raw token or full `https://holosol.xyz/s/<token>` URL) OR let the agent call `holosol_claim_session({ chain: "solana", txSig })`. All 14 chains immediately route via `/s/<token>` (Solana) and `/s/<token>/evm/<chain>` (all 13 EVM chains) with zero payment headers required.

## Quickstart: Vercel AI SDK (`ai`)

```ts
import { generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { holosolTools } from "@holosol/ai-sdk";

const tools = holosolTools({
  // Option A: Zero-SDK plain session token or https://holosol.xyz/s/<token> URL
  sessionToken: process.env.HOLOSOL_SESSION_TOKEN,
  // Option B: x402 v2 per-call signer (optional)
  // signer: async (challenge, selected) => ({ x402Version: 2, accepted: selected, payload: { transaction: base64Tx } }),
});

const result = await generateText({
  model: openai("gpt-4.1-mini"),
  tools,
  prompt: "Check the latest Solana LP events on FTL and query Base eth_chainId on Holosol.",
});

console.log(result.text);
```

## Quickstart: OpenAI Agents SDK (`@openai/agents`)

```ts
import { Agent, run } from "@openai/agents";
import { holosolOpenAIAgentsTools } from "@holosol/ai-sdk";

const agent = new Agent({
  name: "HolosolOnchainAgent",
  instructions: "Use Holosol SuperRPC for 14-chain RPC, 10k gMA, 500k eth_getLogs, and FTL for live 37-DEX Solana LP data.",
  tools: holosolOpenAIAgentsTools({
    sessionToken: process.env.HOLOSOL_SESSION_TOKEN,
  }),
});

const result = await run(agent, "List the 37 Solana DEX venues indexed by FTL.");
console.log(result.finalOutput);
```

You can also pass `target: "openai-agents"` directly to `holosolTools({ target: "openai-agents" })` or convert an existing Vercel tool map with `toOpenAIAgentsTools(tools)`.

## All 14 Supported Chains

| Slug | Chain | CAIP-2 | Standard x402 Endpoint | Zero-SDK Session Endpoint |
| --- | --- | --- | --- | --- |
| `solana` | Solana Mainnet | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | `/rpc` | `/s/<token>` |
| `base` | Base | `eip155:8453` | `/evm/base` | `/s/<token>/evm/base` |
| `ethereum` | Ethereum | `eip155:1` | `/evm/ethereum` | `/s/<token>/evm/ethereum` |
| `arbitrum` | Arbitrum One | `eip155:42161` | `/evm/arbitrum` | `/s/<token>/evm/arbitrum` |
| `optimism` | OP Mainnet | `eip155:10` | `/evm/optimism` | `/s/<token>/evm/optimism` |
| `polygon` | Polygon PoS | `eip155:137` | `/evm/polygon` | `/s/<token>/evm/polygon` |
| `avalanche` | Avalanche C-Chain | `eip155:43114` | `/evm/avalanche` | `/s/<token>/evm/avalanche` |
| `bnb` | BNB Chain | `eip155:56` | `/evm/bnb` | `/s/<token>/evm/bnb` |
| `monad` | Monad | `eip155:143` | `/evm/monad` | `/s/<token>/evm/monad` |
| `sei` | Sei EVM | `eip155:1329` | `/evm/sei` | `/s/<token>/evm/sei` |
| `xlayer` | X Layer | `eip155:196` | `/evm/xlayer` | `/s/<token>/evm/xlayer` |
| `hyperevm` | HyperEVM | `eip155:999` | `/evm/hyperevm` | `/s/<token>/evm/hyperevm` |
| `elysium` | Elysium | `eip155:99901` | `/evm/elysium` | `/s/<token>/evm/elysium` |
| `robinhood` | Robinhood Chain (`4663`) | `eip155:4663` | `/evm/robinhood` | `/s/<token>/evm/robinhood` |

## Running Tests

Zero external install required on Node 22.6+ or Bun:

```bash
node --test test/*.test.ts
# or
bun test
```

## Install

```bash
git clone https://github.com/staccDOTsol/holosol-adapters.git
npm install ./holosol-adapters/ai-sdk
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
