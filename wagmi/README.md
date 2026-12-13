# @holosol/wagmi

Zero-dependency drop-in **Wagmi v2** and **viem v2** transport for [Holosol SuperRPC](https://holosol.xyz) covering all **13 EVM chains** (including **Robinhood Chain `4663`**), **500k-block `eth_getLogs`** auto-chunking, **x402 v2** automatic payment negotiation, and **Zero-SDK `/x402/claim` -> `/s/<token>`** plain-URL sessions.

## Features

- **Drop-in Wagmi v2 & viem v2 `Transport`**: exports `holosolTransport({ chain, sessionToken, signer })` and `createHolosolTransports()` plus ready-to-use `Chain` objects (`robinhoodChain`, `elysiumChain`, `hyperEvmChain`, `monadChain`, `holosolChains`).
- **All 13 Holosol EVM chains + 14-chain `/x402/claim`**: resolves chains by slug, numeric chainId, hex chainId, CAIP-2 string, alias, or viem/Wagmi `Chain` object.
- **Zero-SDK Plain-URL Sessions**: fund with native gas or USDC/USDT/USDG on any of the 14 Holosol chains, call `claimHolosolSession({ chain, txHash })` (or pass `claim: { chain, txHash }` directly to `holosolTransport`), and route calls over `https://holosol.xyz/s/<token>/evm/<chain>`.
- **x402 v2 Auto-Pay**: intercepts HTTP `402` + `PAYMENT-REQUIRED`, echoes `extensions.bazaar`, signs via a Wagmi/viem `WalletClient` (`EIP-3009 TransferWithAuthorization`) or custom async `signer`, retries with `PAYMENT-SIGNATURE`, decodes `PAYMENT-RESPONSE`, and caches reusable session tokens automatically.
- **Zero runtime dependencies**: works in browsers, Node 20+, Bun, and Cloudflare Workers.

## Install

```bash
git clone https://github.com/staccDOTsol/holosol-adapters.git
npm install ./holosol-adapters/wagmi
```

## Quickstart: Wagmi v2 (All 13 EVM Chains incl. Robinhood 4663)

```ts
import { createConfig } from "wagmi";
import { base, mainnet } from "wagmi/chains";
import {
  holosolTransport,
  robinhoodChain,
  createHolosolTransports,
  holosolChains,
} from "@holosol/wagmi";

// Option A: Per-chain configuration
export const config = createConfig({
  chains: [mainnet, base, robinhoodChain],
  transports: {
    [mainnet.id]: holosolTransport({ chain: "ethereum", sessionToken: process.env.HOLOSOL_SESSION }),
    [base.id]: holosolTransport({ chain: "base", sessionToken: process.env.HOLOSOL_SESSION }),
    [robinhoodChain.id]: holosolTransport({ chain: 4663, sessionToken: process.env.HOLOSOL_SESSION }),
  },
});

// Option B: One-liner for all 13 Holosol EVM chains
export const allChainsConfig = createConfig({
  chains: holosolChains,
  transports: createHolosolTransports({ sessionToken: process.env.HOLOSOL_SESSION }),
});
```

## Quickstart: viem v2 with x402 v2 Auto-Pay (`WalletClient` EIP-3009)

```ts
import { createPublicClient } from "viem";
import { holosolTransport, robinhoodChain } from "@holosol/wagmi";

// Pass any Wagmi useWalletClient() / viem WalletClient exposing { account, signTypedData }
const client = createPublicClient({
  chain: robinhoodChain,
  transport: holosolTransport({
    chain: "robinhood",
    signer: walletClient,
    maxPaymentUsd: 0.05,
  }),
});

const blockNumber = await client.getBlockNumber();
```

## Zero-SDK Plain-URL Session (`/x402/claim` -> `/s/<token>/evm/<chain>`)

Send native gas, USDC, USDT, or USDG on any of the 14 Holosol chains to the Holosol treasury (`0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1` on EVM, `EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv` on Solana), then claim a universal session token:

```ts
import { claimHolosolSession, holosolTransport, robinhoodChain } from "@holosol/wagmi";
import { createPublicClient } from "viem";

const session = await claimHolosolSession({
  chain: "base",
  txHash: "0x...",
});

// Universal token works on Solana (/s/<token>) AND all 13 EVM chains (/s/<token>/evm/<chain>)
console.log(session.evmUrls.robinhood); // https://holosol.xyz/s/<token>/evm/robinhood

const client = createPublicClient({
  chain: robinhoodChain,
  transport: holosolTransport({
    chain: robinhoodChain,
    sessionToken: session.sessionToken,
  }),
});
```

Or let `holosolTransport` claim lazily on the first paid RPC call:

```ts
const transport = holosolTransport({
  chain: "robinhood",
  claim: { chain: "solana", txSig: "<solana-tx-signature>" },
});
```

## Supported Chains (13 EVM + Solana Claim)

| Chain | Slug | Chain ID | Hex | CAIP-2 | Endpoint |
| --- | --- | --- | --- | --- | --- |
| Ethereum | `ethereum` | `1` | `0x1` | `eip155:1` | `https://holosol.xyz/evm/ethereum` |
| Base | `base` | `8453` | `0x2105` | `eip155:8453` | `https://holosol.xyz/evm/base` |
| Arbitrum One | `arbitrum` | `42161` | `0xa4b1` | `eip155:42161` | `https://holosol.xyz/evm/arbitrum` |
| OP Mainnet | `optimism` | `10` | `0xa` | `eip155:10` | `https://holosol.xyz/evm/optimism` |
| Polygon PoS | `polygon` | `137` | `0x89` | `eip155:137` | `https://holosol.xyz/evm/polygon` |
| Avalanche C-Chain | `avalanche` | `43114` | `0xa86a` | `eip155:43114` | `https://holosol.xyz/evm/avalanche` |
| BNB Chain | `bnb` | `56` | `0x38` | `eip155:56` | `https://holosol.xyz/evm/bnb` |
| Monad | `monad` | `143` | `0x8f` | `eip155:143` | `https://holosol.xyz/evm/monad` |
| Sei EVM | `sei` | `1329` | `0x531` | `eip155:1329` | `https://holosol.xyz/evm/sei` |
| X Layer | `xlayer` | `196` | `0xc4` | `eip155:196` | `https://holosol.xyz/evm/xlayer` |
| HyperEVM | `hyperevm` | `999` | `0x3e7` | `eip155:999` | `https://holosol.xyz/evm/hyperevm` |
| Elysium | `elysium` | `99901` | `0x1863d` | `eip155:99901` | `https://holosol.xyz/evm/elysium` |
| Robinhood Chain | `robinhood` | `4663` | `0x1237` | `eip155:4663` | `https://holosol.xyz/evm/robinhood` |
| Solana (for `/x402/claim`) | `solana` | n/a | n/a | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | `https://holosol.xyz/rpc` |

## Testing

```bash
node --test test/*.test.mjs
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
