# Holosol DeFi Bots Adapter (`@holosol/defi-bots-adapter`)

Zero-dependency drop-in adapters and migration recipes replacing **Helius** and **QuickNode** in Solana and multi-chain DeFi bots with **Holosol SuperRPC** (`https://holosol.xyz`, 14 chains, 100x+ limits) and **FTL Atomic Composer** (`https://ftl.holosol.xyz`, 37 Solana DEXs, mainnet `lp-zap` v4 `ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`).

## What This Replaces

| Legacy Bottleneck (Helius / QuickNode) | Holosol + FTL Replacement |
| :--- | :--- |
| Monthly API-key plans & signup friction | **Zero-SDK Plain URL** (`/x402/claim` -> `/s/<token>`) OR **x402 v2** per-call payment (0 SOL gas via PayAI / Kobaru / Ultravioleta) |
| `getMultipleAccounts` capped at 100 keys | **10,000 keys** in one call (`100x` fewer roundtrips for Meteora bin arrays & Orca tick arrays) |
| `getSignatureStatuses` capped at 256 sigs | **10,000 signatures** in one call (`~39x` faster Jupiter fill polling) |
| `eth_getLogs` capped at 10k blocks | **500,000 block span** auto-chunked across all 13 EVM chains |
| Proprietary Helius Priority Fee API | Standard `getRecentPrioritizationFees` percentile estimator on Holosol RPC |
| Multi-tx rebalance slippage & failed legs | Single atomic unsigned v0 tx via FTL `/api/composer/tx/batch` (`lp-zap` v4, 1 bp, 0 custody) |
| $500 to $2,500+/mo LP firehose RPC bills | Live 37-DEX Solana LP feed via FTL `GET /api/feed` |

## Two Payment Modes (All 14 Chains)

### 1. Zero-SDK Plain URL (`/x402/claim` -> `/s/<token>`)

Works in unmodified `@solana/web3.js`, `@solana/kit`, `@meteora-ag/dlmm`, `@orca-so/whirlpools`, `viem`, and `ethers`.

Send native gas, `USDC`, `USDT`, or `USDG` (or `NOFLOWERS` on Elysium) on any of the 14 chains to the Holosol treasury:
- Solana SOL treasury: `EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv` (USDC ATA `GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK`)
- EVM treasury (all 13 EVM chains): `0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1`

Then claim one universal session URL valid for both Solana and all 13 EVM chains:

```js
import { claimHolosolSession } from "./src/index.mjs";

const session = await claimHolosolSession({
  chain: "solana",
  txSig: "<your-onchain-tx-signature>",
});

// Drop straight into any existing bot RPC_URL:
// Solana: https://holosol.xyz/s/<token>
// EVM:    https://holosol.xyz/s/<token>/evm/<chain>
console.log(session.solanaUrl, session.evmUrl("base"), session.evmUrl("robinhood"));
```

### 2. x402 v2 Per-Call Payment (Zero Signup, Auto Session Caching)

```js
import { createHolosolConnectionOptions } from "./src/index.mjs";

const cfg = createHolosolConnectionOptions({
  maxAmount: 500, // micro-USDC safety cap
  payHandler: async (requirement) => {
    // Sign 0-SOL-gas USDC transfer using requirement.extra.feePayer
    return { transaction: "<base64-partially-signed-v0-tx>" };
  },
});

// Drop-in @solana/web3.js replacement:
// const connection = new Connection(cfg.endpoint, cfg.connectionConfig);
```

## Drop-In Bot Migration Recipes

### 1. Jupiter v6 Swap Bot (`recipes/jupiter-swap-bot.mjs`)

```js
// Before (Helius / QuickNode):
// const connection = new Connection(`https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`);

// After (Holosol SuperRPC):
import { createJupiterConnectionConfig, createJupiterSwapBot } from "./src/index.mjs";

const cfg = createJupiterConnectionConfig({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN });
// const connection = new Connection(cfg.endpoint, cfg.connectionConfig);

const bot = createJupiterSwapBot({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN });
const fee = await bot.estimatePriorityFee({ writableAccounts: [SOL_MINT, USDC_MINT], percentile: 75 });
const statuses = await bot.batchCheckConfirmations(upTo10kSignatures);
```

### 2. Meteora DLMM Keeper (`recipes/meteora-dlmm-keeper.mjs`)

```js
import { createMeteoraConnectionConfig, createMeteoraDlmmKeeper } from "./src/index.mjs";

const cfg = createMeteoraConnectionConfig({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN });
// const dlmmPool = await DLMM.create(new Connection(cfg.endpoint, cfg.connectionConfig), poolPubkey);

const keeper = createMeteoraDlmmKeeper({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN });
const accounts = await keeper.batchFetchPoolAndBinArrays(upTo10kBinArrayPubkeys);
const signal = keeper.evaluateDlmmRebalance({ activeBinId: 120, lowerBinId: 90, upperBinId: 110 });
if (signal.shouldRebalance) {
  const atomicTx = await keeper.composeAtomicRebalance({ payer, instructions, compose: {} });
}
```

### 3. Orca Whirlpool LP Bot (`recipes/orca-whirlpool-bot.mjs`)

Supports both legacy `@orca-so/whirlpools-sdk` (`@solana/web3.js`) and modern `@orca-so/whirlpools` (`@solana/kit`):

```js
import { createOrcaRpcConfig, createOrcaWhirlpoolBot } from "./src/index.mjs";

const rpcCfg = createOrcaRpcConfig({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN });
// Legacy web3.js: new Connection(rpcCfg.web3.endpoint, rpcCfg.web3.connectionConfig)
// Modern @solana/kit: createSolanaRpc(rpcCfg.kit.rpcUrl)

const bot = createOrcaWhirlpoolBot({ sessionToken: process.env.HOLOSOL_SESSION_TOKEN });
const evalRes = bot.evaluateWhirlpoolPosition({
  currentTickIndex: 1300,
  tickLowerIndex: 0,
  tickUpperIndex: 1280,
  tickSpacing: 64,
});
```

### 4. FTL `/api/composer` Atomic `lp-zap` v4 (`recipes/ftl-atomic-lp-zap.mjs`)

```js
import { createFtlComposerClient, isBlockhashFresh } from "./src/index.mjs";

const ftl = createFtlComposerClient();
const built = await ftl.yolo({ intent: "wrap 0.01 SOL to wSOL", payer });
if (built.simulation?.ok && isBlockhashFresh(built)) {
  // Sign built.closest.transaction locally (0 custody, 1 bp on fee-enabled composed hops)
}
```

## All 14 Supported Chains

| Chain | Slug | CAIP-2 | x402 Endpoint | Zero-SDK Session Endpoint |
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

## Running Tests

```bash
# Deterministic offline unit tests (0 network calls, 0 external deps)
node --test test/*.test.mjs

# Include live read-only smoke checks against holosol.xyz and ftl.holosol.xyz
HOLOSOL_LIVE_SMOKE=1 node --test test/*.test.mjs
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
