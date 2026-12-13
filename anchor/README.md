# `@holosol/anchor-adapter`

Drop-in Anchor TypeScript provider (`createHolosolAnchorProvider`) and `Anchor.toml` helper for [Holosol SuperRPC](https://holosol.xyz) across all 14 chains (Solana Mainnet + 13 EVM chains). Supports both **Zero-SDK `/x402/claim` -> `/s/<token>` plain URLs** and **x402 v2 automatic per-call payments** with zero external runtime dependencies.

## Features

- **`createHolosolAnchorProvider` & `createHolosolAnchorProviderAsync`**: Drop-in factory for `@coral-xyz/anchor` (`AnchorProvider`) and `@solana/web3.js` (`Connection`), plus a built-in zero-dependency Anchor-compatible provider for scripts and tests.
- **Zero-SDK `/x402/claim` -> `/s/<token>`**: Claim a universal plain session URL by funding treasury on any of the 14 chains (Solana `SOL`/`USDC`/`USDT`/`USDG` or 13 EVM chains native gas/`USDC`/`USDT`/`USDG`/`NOFLOWERS`). One token unlocks `https://holosol.xyz/s/<token>` for Solana Anchor and `https://holosol.xyz/s/<token>/evm/<chain>` for all 13 EVM chains.
- **x402 v2 Auto-Pay**: Intercepts HTTP `402` `PAYMENT-REQUIRED`, signs 0-SOL-gas Solana v0 USDC transactions (or native SOL) via PayAI, Kobaru, or Ultravioleta, echoes Bazaar extensions, appends SPL Memo where supported, enforces `maxPaymentUsd`, caches `X-Holosol-Session`, and retries transparently.
- **Automatic Session-to-x402 Failover**: When a `/s/<token>` session runs out of credits (`402`), `createHolosolFetch` can automatically fail over to x402 v2 `/rpc` (or `/evm/<chain>`) using your Anchor wallet payer or dedicated keypair.
- **`Anchor.toml` Helper & CLI (`holosol-anchor`)**: Parse, inspect, and idempotently patch `[provider].cluster` and `[provider].wallet` without altering comments or `[programs.*]` sections.
- **100x+ SuperRPC Limits**: Uncapped `getMultipleAccounts` (10,000 keys), `getSignatureStatuses` (10,000), `getSignaturesForAddress` (10,000), `getBlocks` (5M), JSON-RPC batches (500), and `eth_getLogs` (500k blocks across all 13 EVM chains).

## Install

```bash
git clone https://github.com/staccDOTsol/holosol-adapters.git
npm install ./holosol-adapters/anchor
```

## Quick Start

### 1. Zero-SDK Plain URL in `Anchor.toml` (Works with Unmodified `anchor` CLI)

Fund the Holosol treasury on any of the 14 chains, claim a `/s/<token>` URL, and patch `Anchor.toml`:

```bash
# Solana treasury: EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv (SOL, USDC, USDT, USDG)
# EVM treasury:    0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1 (native, USDC, USDT, USDG, NOFLOWERS)

node ./bin/holosol-anchor.mjs claim \
  --chain solana \
  --tx <SOLANA_TX_SIGNATURE> \
  --write-toml ./Anchor.toml \
  --wallet ~/.config/solana/id.json
```

Or patch `Anchor.toml` directly with an existing token:

```bash
node ./bin/holosol-anchor.mjs patch-toml \
  --file ./Anchor.toml \
  --token <YOUR_SESSION_TOKEN>
```

Resulting `Anchor.toml`:

```toml
[provider]
cluster = "https://holosol.xyz/s/<YOUR_SESSION_TOKEN>"
wallet = "~/.config/solana/id.json"
```

### 2. Drop-In Anchor TypeScript Provider (`createHolosolAnchorProvider`)

#### Option A: From `Anchor.toml` or `sessionToken` (Zero-SDK `/s/<token>`)

```ts
import * as anchor from "@coral-xyz/anchor";
import { Connection } from "@solana/web3.js";
import { createHolosolAnchorProviderFromToml } from "@holosol/anchor-adapter";

const provider = createHolosolAnchorProviderFromToml("./Anchor.toml", {
  ConnectionClass: Connection,
  AnchorProviderClass: anchor.AnchorProvider,
});

anchor.setProvider(provider);
```

#### Option B: Automatic x402 v2 Per-Call Payments (Zero Signup, 0 SOL Gas)

```ts
import * as anchor from "@coral-xyz/anchor";
import { Connection } from "@solana/web3.js";
import { createHolosolAnchorProvider } from "@holosol/anchor-adapter";

const provider = createHolosolAnchorProvider({
  ConnectionClass: Connection,
  AnchorProviderClass: anchor.AnchorProvider,
  wallet: anchor.Wallet.local(), // automatically reused for x402 v2 signing
  facilitator: "payai",          // "auto" | "payai" | "kobaru" | "ultravioleta"
  asset: "usdc",                 // "usdc" (0 SOL gas) | "sol"
  maxPaymentUsd: 0.05,
});

anchor.setProvider(provider);
```

#### Option C: Automatic Peer Detection (Async)

```ts
import { createHolosolAnchorProviderAsync } from "@holosol/anchor-adapter";

// Automatically imports `@coral-xyz/anchor` and `@solana/web3.js` if installed.
const provider = await createHolosolAnchorProviderAsync({
  sessionToken: process.env.HOLOSOL_SESSION_TOKEN,
  keypairPath: "~/.config/solana/id.json",
});
```

#### Option D: Cross-Chain Solana Anchor + 13 EVM Chains on One Session

```ts
const baseRpc = provider.holosol.createEvmRpcClient("base");
const chainId = await baseRpc.request("eth_chainId");
const robinhoodUrl = provider.holosol.getRpcUrl("robinhood"); // /s/<token>/evm/robinhood
```

## Supported Chains (All 14)

| Chain | Slug | CAIP-2 | x402 v2 Endpoint | Zero-SDK Session URL |
| :--- | :--- | :--- | :--- | :--- |
| Solana Mainnet | `solana` | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | `https://holosol.xyz/rpc` | `https://holosol.xyz/s/<token>` |
| Ethereum | `ethereum` | `eip155:1` | `https://holosol.xyz/evm/ethereum` | `https://holosol.xyz/s/<token>/evm/ethereum` |
| Base | `base` | `eip155:8453` | `https://holosol.xyz/evm/base` | `https://holosol.xyz/s/<token>/evm/base` |
| Arbitrum One | `arbitrum` | `eip155:42161` | `https://holosol.xyz/evm/arbitrum` | `https://holosol.xyz/s/<token>/evm/arbitrum` |
| OP Mainnet | `optimism` | `eip155:10` | `https://holosol.xyz/evm/optimism` | `https://holosol.xyz/s/<token>/evm/optimism` |
| Polygon PoS | `polygon` | `eip155:137` | `https://holosol.xyz/evm/polygon` | `https://holosol.xyz/s/<token>/evm/polygon` |
| Avalanche C-Chain | `avalanche` | `eip155:43114` | `https://holosol.xyz/evm/avalanche` | `https://holosol.xyz/s/<token>/evm/avalanche` |
| BNB Chain | `bnb` | `eip155:56` | `https://holosol.xyz/evm/bnb` | `https://holosol.xyz/s/<token>/evm/bnb` |
| Monad | `monad` | `eip155:143` | `https://holosol.xyz/evm/monad` | `https://holosol.xyz/s/<token>/evm/monad` |
| Sei EVM | `sei` | `eip155:1329` | `https://holosol.xyz/evm/sei` | `https://holosol.xyz/s/<token>/evm/sei` |
| X Layer | `xlayer` | `eip155:196` | `https://holosol.xyz/evm/xlayer` | `https://holosol.xyz/s/<token>/evm/xlayer` |
| HyperEVM | `hyperevm` | `eip155:999` | `https://holosol.xyz/evm/hyperevm` | `https://holosol.xyz/s/<token>/evm/hyperevm` |
| Elysium | `elysium` | `eip155:99901` | `https://holosol.xyz/evm/elysium` | `https://holosol.xyz/s/<token>/evm/elysium` |
| Robinhood Chain | `robinhood` (`4663`) | `eip155:4663` | `https://holosol.xyz/evm/robinhood` | `https://holosol.xyz/s/<token>/evm/robinhood` |

## Testing

Requires Node.js >= 20 (zero `npm install` needed):

```bash
node --test ./test/*.test.mjs
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
