<a href="https://fullstacc.fun"><img src="https://fullstacc.fun/hero.svg" alt="FullStacc Radio — Night Shift 24/7. Listen live." width="100%"></a>

▶ **[Listen live — FullStacc Radio 24/7](https://fullstacc.fun)** · [Embed the player](https://fullstacc.fun/embed) · [Stream URL](https://fullstacc.fun/stream)

---

# Holosol SuperRPC Adapters & Ecosystem Integrations

Drop-in adapters, CLI kits, agent plugins, IDE MCP configs, and API collections for **[Holosol SuperRPC](https://holosol.xyz)**: zero-signup 14-chain Solana + EVM JSON-RPC with 100x+ auto-chunked limits (`10k gMA`, `10k gSFA`, `5M getBlocks`, `500k eth_getLogs`, `500` batch).

Every adapter supports **both** payment rails across all **14 chains** (`solana` + `ethereum`, `base`, `arbitrum`, `optimism`, `polygon`, `avalanche`, `bnb`, `monad`, `sei`, `xlayer`, `hyperevm`, `elysium`, `robinhood` / `4663`):

1. **Zero-SDK Plain URL**: send native gas, `USDC`, `USDT`, or `USDG` on any of the 14 chains, call `POST https://holosol.xyz/x402/claim`, and drop the returned plain URL (`https://holosol.xyz/s/<token>` or `https://holosol.xyz/s/<token>/evm/<chain>`) into any unmodified RPC client.
2. **x402 v2 Per-Call Auto-Pay (`0 SOL` gas)**: automatic `HTTP 402 PAYMENT-REQUIRED` -> PayAI / Kobaru / Ultravioleta USDC signing (with Bazaar echo + `X-Holosol-Session` reuse).

## Zero-Install Quickstart (Node 20+, No `npm install`)

```bash
# 1. Local x402 RPC bridge (Solana 127.0.0.1:8899 + 13 EVM chains 127.0.0.1:8545/<chain>):
curl -fsSL https://holosol.xyz/proxy.mjs | node --input-type=module
# Pass flags (Node 20/22/24 stdin requires "-" before flags):
curl -fsSL https://holosol.xyz/proxy.mjs | node --input-type=module - --session hs_...

# 2. Download the hosted zero-dep ESM fetch drop-in for Node 20+ / Bun:
curl -fsSL https://holosol.xyz/fetch.mjs -o holosol-fetch.mjs
# Then: import { createHolosolFetch } from "./holosol-fetch.mjs";
# (Deno and browsers also support direct URL import from "https://holosol.xyz/fetch.mjs".)

# 3. Zero-SDK plain URL (unmodified web3.js, viem, ethers, solana-cli, cast):
curl -sS -X POST https://holosol.xyz/x402/claim \
  -H 'Content-Type: application/json' \
  -d '{"chain":"solana","txSig":"<confirmed_tx_sig>"}'

# 4. Live x402 v2 Solana mainnet compact snapshots (range-streamable from holosol-chi-1):
# GET https://chi1.holosol.xyz/genesis.tar.bz2
# GET https://chi1.holosol.xyz/snapshot.tar.bz2
# GET https://chi1.holosol.xyz/incremental-snapshot.tar.bz2
```

## Live Verification: Holosol Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`, SSE: `https://holosol.xyz/pulse/sse`)
- **HX402 Token-2022 Genesis Mint (On-Chain x402 v2 Proof)**:
  - Mint: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`
  - Settlement program (`sBPFv3`): `HKiSnPXaozmjKS3LavS4ic6w5JghC15gQKX7RYAwC24V`
  - Verify live on-chain spec & metadata:
    ```bash
    curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D
    ```

## Direct Git Installs (Python & Go)

```bash
# Python adapters (zero mandatory dependencies):
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=web3py"
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=solana-py"
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=langchain/python"
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=a2a-crewai"

# Go adapter (zero external dependencies):
go get github.com/staccDOTsol/holosol-adapters/go@main
```

## All 14 Drop-In Adapters

| Adapter | Path | Target Stack | Quickstart |
| --- | --- | --- | --- |
| **Wagmi / Viem** | [`wagmi/`](./wagmi/) | Wagmi v2 + Viem (13 EVM chains incl. Robinhood `4663`) | `import { holosolTransport } from "./wagmi/src/index.mjs"` |
| **Anchor (Solana)** | [`anchor/`](./anchor/) | `@coral-xyz/anchor` provider + `Anchor.toml` | `import { createHolosolAnchorProvider } from "./anchor/src/index.mjs"` |
| **web3.py** | [`web3py/`](./web3py/) | Python `web3.py` (`HolosolHTTPProvider`, 500k `eth_getLogs`) | `from holosol_web3py import HolosolHTTPProvider` |
| **solana-py / solders** | [`solana-py/`](./solana-py/) | Python sync/async `HolosolSolanaClient` (`10k gMA`) | `from holosol_solana import HolosolSolanaClient` |
| **Go Clients** | [`go/`](./go/) | Zero-dep `net/http.RoundTripper` for `go-ethereum` & `solana-go` | `hc := holosol.NewHTTPClient(holosol.WithSessionToken(tok))` |
| **CLI Kit** | [`cli-kit/`](./cli-kit/) | `solana-cli`, `cast`, `forge`, `anvil`, `agave` | `eval "$(./cli-kit/holosol-env.sh claim solana <txSig>)"` |
| **DeFi / MEV Bots** | [`defi-bots/`](./defi-bots/) | Jupiter, Meteora DLMM, Orca Whirlpool, FTL `lp-zap` | `import { createHolosolConnectionOptions, createHolosolFetch } from "./defi-bots/src/index.mjs"` |
| **LangChain / LangGraph** | [`langchain/`](./langchain/) | TS + Python `HolosolRpcTool`, `HolosolClaimTool`, `FtlFeedTool` | `import { HolosolRpcTool, createHolosolLangGraphToolkit } from "./langchain/ts/index.ts"` |
| **AI SDK & OpenAI Agents** | [`ai-sdk/`](./ai-sdk/) | `holosolTools()` for `ai` + OpenAI Agents SDK | `import { holosolTools } from "./ai-sdk/src/index.ts"` |
| **ElizaOS Plugin** | [`eliza-plugin-holosol/`](./eliza-plugin-holosol/) | ElizaOS agent plugin (`holosol` 14-chain RPC + FTL `lp-zap`) | `import { holosolPlugin } from "./eliza-plugin-holosol/src/index.mjs"` |
| **Solana Agent Kit** | [`solana-agent-kit-holosol/`](./solana-agent-kit-holosol/) | SendAI Solana Agent Kit plugin (`10k gMA`, `/x402/claim`, FTL) | `import { createHolosolPlugin } from "./solana-agent-kit-holosol/src/index.mjs"` |
| **IDE MCP Configs** | [`ide-mcp-configs/`](./ide-mcp-configs/) | 1-click MCP (`https://holosol.xyz/mcp`) for Claude, Cursor, Windsurf, Cline, Zed, VS Code, OpenClaw | `./ide-mcp-configs/install-mcp.sh --list` |
| **A2A + CrewAI / AutoGen** | [`a2a-crewai/`](./a2a-crewai/) | Python A2A Agent Card (`/.well-known/agent-card.json`) + CrewAI/AutoGen tools | `from holosol_a2a import HolosolA2AClient` |
| **API Collections** | [`api-collections/`](./api-collections/) | Postman v2.1, Bruno, Insomnia, HTTPie for all 14 chains + `/x402/claim` + `/mcp` + FTL | Import from [`api-collections/`](./api-collections/) |

## Public SDK Forks (Native x402 v2 SuperRPC Support)

- **`@solana/web3.js` fork**: [staccDOTsol/solana-web3.js (`feat/holosol-x402-rpc`)](https://github.com/staccDOTsol/solana-web3.js/tree/feat/holosol-x402-rpc)
- **`@solana/kit` fork**: [staccDOTsol/kit (`feat/holosol-x402-transport`)](https://github.com/staccDOTsol/kit/tree/feat/holosol-x402-transport)
- **`viem` fork**: [staccDOTsol/viem (`feat/holosol-x402-transport`)](https://github.com/staccDOTsol/viem/tree/feat/holosol-x402-transport)
- **`ethers.js` fork**: [staccDOTsol/ethers.js (`feat/holosol-x402-provider`)](https://github.com/staccDOTsol/ethers.js/tree/feat/holosol-x402-provider)

## Core Infrastructure & Live Proof

- **Holosol Core Gateway, Local Proxy & Multi-Language SDKs**: [staccDOTsol/holosol-iaas](https://github.com/staccDOTsol/holosol-iaas) (`sdks/holosol-proxy`, `sdks/js`, `sdks/python`, `sdks/rust`, `sdks/go`)
- **FTL (37-DEX Solana LP Aggregator & Mainnet `lp-zap` Composer)**: [staccDOTsol/ftl](https://github.com/staccDOTsol/ftl) · Live at [https://ftl.holosol.xyz](https://ftl.holosol.xyz)
- **Live Discovery**: [`/.well-known/x402.json`](https://holosol.xyz/.well-known/x402.json) · [`/mcp`](https://holosol.xyz/mcp) · [`/llms.txt`](https://holosol.xyz/llms.txt) · [`/openapi.json`](https://holosol.xyz/openapi.json)

## License

MIT. See [LICENSE](./LICENSE).
