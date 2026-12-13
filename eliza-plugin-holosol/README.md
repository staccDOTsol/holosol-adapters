# @holosol/plugin-eliza

Zero-dependency drop-in ElizaOS plugin for:
- **Holosol SuperRPC** (`https://holosol.xyz`): 14 chains (Solana + 13 EVM chains including Robinhood Chain `4663`), 100x+ uncapped limits (`10k` `getMultipleAccounts`, `500k` `eth_getLogs`, `500` JSON-RPC batch), x402 v2 per-call settlement, 5-call free read trial, and Zero-SDK `/x402/claim` plain-URL sessions (`/s/<token>` and `/s/<token>/evm/<chain>`).
- **FTL** (`https://ftl.holosol.xyz`): live 37-DEX Solana LP firehose, hot LP tokens, wallet leaderboard, and mainnet `lp-zap` v4 Composer (`ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`, 1 bp fee, 0 custody).

Compatible with ElizaOS v1 and v2 (`Plugin`, `Action`, `Provider`, `Service`).

## Install

```bash
git clone https://github.com/staccDOTsol/holosol-adapters.git
npm install ./holosol-adapters/eliza-plugin-holosol
```

## Quick Start

### 1. Drop Into Any ElizaOS Character or Runtime

```js
import { holosolPlugin } from "@holosol/plugin-eliza";

export const character = {
  name: "HolosolAgent",
  plugins: [holosolPlugin],
  settings: {
    HOLOSOL_BASE_URL: "https://holosol.xyz",
    HOLOSOL_FTL_BASE_URL: "https://ftl.holosol.xyz",
    // Optional: pre-claimed Zero-SDK session token (or claim dynamically at runtime via HOLOSOL_CLAIM_SESSION)
    HOLOSOL_SESSION_TOKEN: process.env.HOLOSOL_SESSION_TOKEN,
  },
};
```

### 2. Custom x402 v2 Auto-Pay Signer

```js
import { createHolosolPlugin } from "@holosol/plugin-eliza";

const plugin = createHolosolPlugin({
  paymentPreferences: {
    preferredNetwork: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    preferredAsset: "USDC",
  },
  paymentSigner: async ({ paymentRequired, selectedOption, chain }) => {
    // Sign an x402 v2 payment payload using your agent wallet and return either
    // a JSON object or an already base64-encoded PAYMENT-SIGNATURE string.
    return signX402Payment({ paymentRequired, selectedOption, chain });
  },
});
```

### 3. Zero-SDK Plain-URL Flow (`/x402/claim` -> `/s/<token>`)

Send native gas or `USDC` / `USDT` / `USDG` / `NOFLOWERS` on any of the 14 chains:
- **Solana treasury**: `EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv` (`USDC` ATA `GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK`, `USDT` ATA `8VM3gbvNYd9LydmCcdtZwMgPuyLSzRzdeaEavK7SHfYn`, `USDG` ATA `Dibtg6GPVibCrDdX3FEs5gBVQksziGeaVTuSNus4TZLC`)
- **EVM treasury (all 13 chains)**: `0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1`

Then invoke the `HOLOSOL_CLAIM_SESSION` action (or `service.holosol.claimSession({ chain, txHash })`). The returned token activates plain URLs across all 14 chains automatically:
- Solana: `https://holosol.xyz/s/<token>`
- EVM: `https://holosol.xyz/s/<token>/evm/<chain>`

If credits exhaust (`HTTP 402` on `/s/<token>`) and a `paymentSigner` is configured, `HolosolClient` falls back to x402 v2 per-call payment on `/rpc` or `/evm/<chain>`.

## Included ElizaOS Actions

| Action | Purpose |
| --- | --- |
| `HOLOSOL_RPC_CALL` | Execute JSON-RPC 2.0 calls across all 14 chains via `/s/<token>`, 5-call free trial, or x402 v2 auto-pay. |
| `HOLOSOL_CLAIM_SESSION` | Call `POST /x402/claim` with a Solana `txSig` or EVM `txHash` and activate universal `/s/<token>` URLs across all 14 chains. |
| `HOLOSOL_FTL_LP_FEED` | Query FTL live LP feed (optional `venue` filter), hot LP tokens, all 37 indexed DEX venues, wallet leaderboard, stream status, and `lp-zap` v4 Composer health. |
| `HOLOSOL_DISCOVER_CHAINS` | List all 14 chains, uncapped limits, active session URLs, or run free 0-credit probes (`getVersion` / `eth_chainId`). |

## Included ElizaOS Providers

| Provider | Context Injected |
| --- | --- |
| `HOLOSOL_RPC_CONTEXT` | 14-chain directory, active auth mode (Zero-SDK session vs x402 v2 vs 5-call trial), remaining credits/trial, uncapped limits, Official MCP `xyz.holosol/superrpc`, and claim treasuries. |
| `HOLOSOL_FTL_LP_FEED` | TTL-cached live FTL stream slot, hot LP tokens, recent LP add/remove events across 37 Solana DEXs, and `lp-zap` v4 program metadata. |

## Supported 14 Chains

| Slug | Chain | CAIP-2 | Chain ID | Direct Endpoint | Zero-SDK Session URL |
| --- | --- | --- | --- | --- | --- |
| `solana` | Solana Mainnet | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | n/a | `/rpc` | `/s/<token>` |
| `ethereum` | Ethereum | `eip155:1` | `0x1` (1) | `/evm/ethereum` | `/s/<token>/evm/ethereum` |
| `base` | Base | `eip155:8453` | `0x2105` (8453) | `/evm/base` | `/s/<token>/evm/base` |
| `arbitrum` | Arbitrum One | `eip155:42161` | `0xa4b1` (42161) | `/evm/arbitrum` | `/s/<token>/evm/arbitrum` |
| `optimism` | OP Mainnet | `eip155:10` | `0xa` (10) | `/evm/optimism` | `/s/<token>/evm/optimism` |
| `polygon` | Polygon PoS | `eip155:137` | `0x89` (137) | `/evm/polygon` | `/s/<token>/evm/polygon` |
| `avalanche` | Avalanche C-Chain | `eip155:43114` | `0xa86a` (43114) | `/evm/avalanche` | `/s/<token>/evm/avalanche` |
| `bnb` | BNB Chain | `eip155:56` | `0x38` (56) | `/evm/bnb` | `/s/<token>/evm/bnb` |
| `monad` | Monad | `eip155:143` | `0x8f` (143) | `/evm/monad` | `/s/<token>/evm/monad` |
| `sei` | Sei EVM | `eip155:1329` | `0x531` (1329) | `/evm/sei` | `/s/<token>/evm/sei` |
| `xlayer` | X Layer | `eip155:196` | `0xc4` (196) | `/evm/xlayer` | `/s/<token>/evm/xlayer` |
| `hyperevm` | HyperEVM | `eip155:999` | `0x3e7` (999) | `/evm/hyperevm` | `/s/<token>/evm/hyperevm` |
| `elysium` | Elysium | `eip155:99901` | `0x1863d` (99901) | `/evm/elysium` | `/s/<token>/evm/elysium` |
| `robinhood` | Robinhood Chain | `eip155:4663` | `0x1237` (4663) | `/evm/robinhood` | `/s/<token>/evm/robinhood` |

## Environment Variables

- `HOLOSOL_BASE_URL` (default `https://holosol.xyz`)
- `HOLOSOL_FTL_BASE_URL` (default `https://ftl.holosol.xyz`)
- `HOLOSOL_DEFAULT_CHAIN` (default `solana`)
- `HOLOSOL_SESSION_TOKEN` (optional pre-claimed `/s/<token>` session)
- `HOLOSOL_AUTO_PAY` (default `true`; set `false` to disable automatic x402 v2 retry)

## Running Tests

```bash
npm test
```

Runs the local `node --test` suite covering all 14 chains, x402 v2 negotiation, `/x402/claim` + `/s/<token>` sessions, FTL 37-DEX endpoints, and ElizaOS actions/providers/services.

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
