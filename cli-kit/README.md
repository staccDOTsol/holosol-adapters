# `@holosol/cli-kit` (`holosol-env.sh` + `holosol-claim.mjs`)

Zero-dependency 1-liner CLI kit for `solana-cli`, `agave`, `cast`, `forge`, and `anvil` on [Holosol SuperRPC](https://holosol.xyz) across all 14 chains (`solana` + 13 EVM chains, 100x+ uncapped limits).

Supports BOTH:
1. **Zero-SDK Plain-URL Sessions** (`POST /x402/claim` -> `/s/<token>` & `/s/<token>/evm/<chain>`): works in unmodified `solana-cli`, `agave-validator`, `solana-test-validator`, `cast`, `forge`, and `anvil` with zero SDK changes.
2. **Native x402 v2 Per-Call Payment** (`HTTP 402 PAYMENT-REQUIRED` -> external signer -> `PAYMENT-SIGNATURE` -> `HTTP 200 PAYMENT-RESPONSE`).

## Quickstart (1-Liner)

```bash
# Option A: source into bash or zsh (registers `holosol-env` function)
source ./holosol-env.sh

# Option B: symlink onto PATH
ln -sf "$(pwd)/holosol-env.sh" /usr/local/bin/holosol-env
```

Send native gas (`SOL`, `ETH`, `POL`, `AVAX`, `BNB`, `MON`, `SEI`, `OKB`, `HYPE`, `ELS`) or `USDC` / `USDT` / `USDG` (`NOFLOWERS` on Elysium) on any of the 14 supported chains, then claim once to export plain `/s/<token>` URLs for **all 14 chains**:

```bash
# Claim from Solana or any of the 13 EVM chains (accepts slugs, aliases, chain IDs)
eval "$(holosol-env claim solana <txSig>)"
eval "$(holosol-env claim base 0x<txHash>)"
eval "$(holosol-env claim 4663 0x<txHash>)"    # Robinhood Chain (chainId 4663 / 0x1237)
```

Now every stock CLI works immediately:

```bash
# solana-cli & agave
solana --url "$SOLANA_RPC_URL" slot
holosol-env solana-config                    # runs: solana config set --url "$SOLANA_RPC_URL" --ws wss://rpc.holosol.xyz/ws
holosol-env agave monitor                    # runs: agave-validator --url "$SOLANA_RPC_URL" monitor
holosol-env agave test-validator --clone <pubkey>

# Foundry: cast, forge, anvil (auto-wired to ETH_RPC_URL / FOUNDRY_ETH_RPC_URL / ANVIL_FORK_URL)
cast block-number
holosol-env cast base block-number
holosol-env cast arbitrum logs --from-block 0 --to-block 500000
holosol-env forge robinhood test --fork-url "$ROBINHOOD_RPC_URL"
holosol-env anvil optimism                   # runs: anvil --fork-url "$OPTIMISM_RPC_URL"

# Instant 0ms active-chain switch (no network call)
eval "$(holosol-env switch ethereum)"

# Generate [rpc_endpoints] block for foundry.toml
holosol-env foundry-toml >> foundry.toml

# Cleanly unset all exported vars
eval "$(holosol-env unset)"
```

## x402 v2 Per-Call Quoting & Calling

```bash
# Decode live HTTP 402 PAYMENT-REQUIRED header (checks <= 12 KiB Node v24 limit)
holosol-env x402-quote solana getSlot
holosol-env x402-quote base eth_getLogs

# Free 0-credit probes across all 14 chains (getVersion / eth_chainId)
holosol-env probe

# Execute JSON-RPC using /s/<token> OR x402 v2 external signer command (zero keys stored in cli-kit)
holosol-env x402-rpc base eth_blockNumber '[]' --force-x402 --payment-cmd ./my-x402-signer
```

## Exported Variables (All 14 Chains)

| Variable | Value |
| --- | --- |
| `SOLANA_RPC_URL`, `HOLOSOL_RPC_SOLANA` | `https://holosol.xyz/s/<token>` |
| `HOLOSOL_SOLANA_WS_URL` | `wss://rpc.holosol.xyz/ws` |
| `HOLOSOL_SOLANA_GRPC_URL` | `https://grpc.holosol.xyz:443` |
| `ETH_RPC_URL`, `FOUNDRY_ETH_RPC_URL`, `ANVIL_FORK_URL` | `https://holosol.xyz/s/<token>/evm/<activeEvmChain>` |
| `RPC_URL` | Active chain `/s/<token>` URL |
| `HOLOSOL_RPC_<CHAIN>` & `<CHAIN>_RPC_URL` | Plain `/s/<token>/evm/<chain>` for `ethereum`, `base`, `arbitrum`, `optimism`, `polygon`, `avalanche`, `bnb`, `monad`, `sei`, `xlayer`, `hyperevm`, `elysium`, `robinhood` |

## Zero-SDK Deposit Addresses

Run `holosol-env deposit-info` anytime:
- **Solana** (`SOL`, `USDC`, `USDT`, `USDG`): `EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv`
- **All 13 EVM Chains** (native gas, `USDC`, `USDT`, `USDG`, plus `NOFLOWERS` on Elysium): `0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1`

## Run Tests

Requires Node.js 20+ and `bash` (zero `npm install` needed):

```bash
npm test
# or individually:
node --test test/holosol-claim.test.mjs
bash test/holosol-env.test.sh
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
