# Holosol SuperRPC & FTL API Collections

Validated API collections for **Postman v2.1**, **Bruno**, **Insomnia v4**, and **HTTPie** generated from one canonical source of truth ([`spec/endpoints.mjs`](./spec/endpoints.mjs)).

Covers **64 endpoints** across **6 folders**:

1. **Discovery & Telemetry**: `/.well-known/x402.json`, `/.well-known/mcp.json`, `/.well-known/agent-card.json`, `/openapi.json`, `/llms.txt`, `/x402/pricing`, `/api/fleet-stats`, `/api/funnel`, `/health`, `/snapshots/latest.json`
2. **Zero-SDK Plain URLs (`/x402/claim` -> `/s/:token`)**: `GET /x402/claim`, `POST /x402/claim` (Solana & EVM top-up, with auto-capture of `sessionToken` in Postman and Bruno), `POST /s/:token`, `POST /s/:token/evm/:chain`
3. **Solana Mainnet RPC (`/rpc`)**: Free probes (`getVersion`, `getHealth`), x402 v2 force-402 challenge (`X-Holosol-Force-402: 1`), x402 v2 paid calls (`PAYMENT-SIGNATURE`), and 100x+ auto-chunked methods (`getMultipleAccounts` 10k, `getSignaturesForAddress` 10k, JSON-RPC batch 500)
4. **All 13 EVM Chains (`/evm/:chain`)**: Dedicated free `eth_chainId` probes for every chain (`base`, `ethereum`, `arbitrum`, `optimism`, `polygon`, `avalanche`, `bnb`, `monad`, `sei`, `xlayer`, `hyperevm`, `elysium`, `robinhood`), plus x402 v2 challenge, x402 v2 paid calls, and 500k auto-split `eth_getLogs`
5. **Official MCP Server (`/mcp`, `xyz.holosol/superrpc`)**: `GET /mcp`, `initialize`, `tools/list`, and all tool calls (`holosol_chains`, `holosol_quote`, `holosol_funnel`, `holosol_rpc_call`, `holosol_pricing`, `holosol_fleet_stats`, `holosol_claim_session`)
6. **FTL Atomic Composer (`https://ftl.holosol.xyz/api/composer/*` + Firehose)**: `health` (v4.1.0, `ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`, 1 bp fee), `idl/:program`, `idl/:program/requirements/:ix`, `recipes/:program`, `learn/:program`, `research`, `intent`, `yolo`, `tx/build`, `diagnose`, `tx/batch` (`compose: {}`), `send`, plus `/api/status`, `/api/venues/solana` (37 DEXs), `/api/feed`, and `/api/leaderboard/wallets`

## Both Payment Paths Supported

- **Zero-SDK Plain URLs (unmodified `web3.js`, `viem`, `ethers`, `solana-cli`, `cast`, MetaMask, Rabby)**:
  1. Inspect treasuries with `GET https://holosol.xyz/x402/claim`.
  2. Send native gas or USDC/USDT/USDG on any of the 14 chains, then call `POST https://holosol.xyz/x402/claim` with `{"chain":"solana","txSig":"..."}` (or `{"chain":"base","txHash":"0x..."}`).
  3. Use the returned `https://holosol.xyz/s/<token>` (Solana) and `https://holosol.xyz/s/<token>/evm/<chain>` (all 13 EVM chains) anywhere a plain RPC URL is expected.
- **x402 v2 Per-Call Payment**:
  1. Send any paid JSON-RPC request without payment (or include `X-Holosol-Force-402: 1` to skip the 5-call first-contact read trial) -> HTTP `402` with base64 `PAYMENT-REQUIRED` header.
  2. Sign the quote and retry with `PAYMENT-SIGNATURE: <base64>` -> HTTP `200` + `PAYMENT-RESPONSE`.

## Quick Import

| Client | Artifact | How to Import |
| --- | --- | --- |
| **Postman v2.1** | [`postman/holosol-superrpc.postman_collection.json`](./postman/holosol-superrpc.postman_collection.json)<br>[`postman/holosol-production.postman_environment.json`](./postman/holosol-production.postman_environment.json) | Postman -> **Import** -> select both JSON files -> choose **Holosol SuperRPC Production** environment. |
| **Bruno** | [`bruno/`](./bruno/) (`bruno.json` + 72 `.bru` files) | Bruno -> **Open Collection** -> select the `bruno/` folder -> select `production` environment. |
| **Insomnia v4** | [`insomnia/holosol-superrpc.insomnia.json`](./insomnia/holosol-superrpc.insomnia.json) | Insomnia -> **Import** -> select `holosol-superrpc.insomnia.json`. |
| **HTTPie** | [`httpie/holosol-superrpc.httpie.json`](./httpie/holosol-superrpc.httpie.json)<br>[`httpie/commands.sh`](./httpie/commands.sh) | HTTPie Desktop -> **Import** -> select `holosol-superrpc.httpie.json`.<br>CLI: `./httpie/commands.sh --list` then `./httpie/commands.sh cmd_telemetry_funnel`. |

## All 14 Holosol Chains

| # | Slug | Chain | CAIP-2 | Chain ID | x402 Endpoint | Zero-SDK Session URL |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `solana` | Solana Mainnet | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | `n/a` | `POST /rpc` | `POST /s/:token` |
| 2 | `base` | Base | `eip155:8453` | `0x2105` | `POST /evm/base` | `POST /s/:token/evm/base` |
| 3 | `ethereum` | Ethereum | `eip155:1` | `0x1` | `POST /evm/ethereum` | `POST /s/:token/evm/ethereum` |
| 4 | `arbitrum` | Arbitrum One | `eip155:42161` | `0xa4b1` | `POST /evm/arbitrum` | `POST /s/:token/evm/arbitrum` |
| 5 | `optimism` | OP Mainnet | `eip155:10` | `0xa` | `POST /evm/optimism` | `POST /s/:token/evm/optimism` |
| 6 | `polygon` | Polygon PoS | `eip155:137` | `0x89` | `POST /evm/polygon` | `POST /s/:token/evm/polygon` |
| 7 | `avalanche` | Avalanche C-Chain | `eip155:43114` | `0xa86a` | `POST /evm/avalanche` | `POST /s/:token/evm/avalanche` |
| 8 | `bnb` | BNB Chain | `eip155:56` | `0x38` | `POST /evm/bnb` | `POST /s/:token/evm/bnb` |
| 9 | `monad` | Monad | `eip155:143` | `0x8f` | `POST /evm/monad` | `POST /s/:token/evm/monad` |
| 10 | `sei` | Sei EVM | `eip155:1329` | `0x531` | `POST /evm/sei` | `POST /s/:token/evm/sei` |
| 11 | `xlayer` | X Layer | `eip155:196` | `0xc4` | `POST /evm/xlayer` | `POST /s/:token/evm/xlayer` |
| 12 | `hyperevm` | HyperEVM | `eip155:999` | `0x3e7` | `POST /evm/hyperevm` | `POST /s/:token/evm/hyperevm` |
| 13 | `elysium` | Elysium | `eip155:99901` | `0x1863d` | `POST /evm/elysium` | `POST /s/:token/evm/elysium` |
| 14 | `robinhood` | Robinhood Chain | `eip155:4663` | `0x1237` | `POST /evm/robinhood` | `POST /s/:token/evm/robinhood` |

## Regenerate & Validate Locally

Zero external npm dependencies required (Node 20+ built-ins only):

```bash
# Regenerate all 4 formats deterministically from spec/endpoints.mjs
npm run generate

# Run full offline schema, JSON, Bru DSL, Insomnia referential integrity, HTTPie, and secret-hygiene tests
npm test

# Optional: run non-destructive live smoke probes against holosol.xyz and ftl.holosol.xyz
npm run test:live
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
