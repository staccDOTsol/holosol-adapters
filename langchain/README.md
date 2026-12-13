# Holosol LangChain & LangGraph Tools (TypeScript + Python)

Drop-in TypeScript and Python LangChain / LangGraph tools wired to:

- **Holosol SuperRPC** (`https://holosol.xyz`): 14 chains (Solana + 13 EVM chains including Base, Ethereum, Arbitrum, Optimism, Polygon, Avalanche, BNB, Monad, Sei, X Layer, HyperEVM, Elysium, Robinhood `4663`), 100x+ limits (`10k getMultipleAccounts`, `500k eth_getLogs`), 5-call free read trial, **x402 v2** auto-payment, and **Zero-SDK `/x402/claim` -> `/s/<token>`** universal plain-URL sessions.
- **Holosol Official MCP** (`https://holosol.xyz/mcp`, registry `xyz.holosol/superrpc`): Streamable-HTTP JSON-RPC 2.0 + SSE loader turning remote MCP tools into LangChain/LangGraph tools.
- **FTL** (`https://ftl.holosol.xyz`): Live 37-DEX Solana LP firehose and mainnet `lp-zap` v4 atomic Composer (`ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ`, 1 bp fee).

Zero mandatory third-party runtime dependencies in both TypeScript (Node 20+/24 or Bun) and Python (3.10+ stdlib), with direct adapters for `@langchain/core` (`toLangChainTool`), `langchain_core` (`to_langchain_tool`), OpenAI function calling (`toOpenAITool` / `to_openai_tool`), and LangGraph `ToolNode` (`createHolosolLangGraphToolkit` / `create_holosol_toolkit`).

## Exported Tools

| Tool | Purpose | Endpoint |
| --- | --- | --- |
| `HolosolRpcTool` | 14-chain JSON-RPC with x402 v2 auto-pay, 5-call free trial tracking, and Zero-SDK `/s/<token>` routing | `https://holosol.xyz/rpc`, `/evm/{chain}`, `/s/{token}` |
| `HolosolClaimTool` | Claim a universal Zero-SDK session token from any on-chain native gas or stablecoin (`USDC`/`USDT`/`USDG`/`NOFLOWERS`) deposit across all 14 chains | `POST https://holosol.xyz/x402/claim` |
| `HolosolMcpLoader` | Streamable-HTTP MCP client (`initialize`, `tools/list`, `tools/call`, JSON + SSE) loading remote Holosol MCP tools | `POST https://holosol.xyz/mcp` |
| `FtlFeedTool` | Live LP feed, hot tokens, 37 DEX venues, wallet leaderboard, `composer_learn`, `composer_intent`, `composer_yolo`, swap `quote`, and `zap_plan` | `https://ftl.holosol.xyz/api/*` |

## TypeScript Quickstart

```ts
import {
  createHolosolLangGraphToolkit,
  HolosolMcpLoader,
} from "./ts/index.ts";

// Shared session store: claiming via HolosolClaimTool immediately upgrades HolosolRpcTool to /s/<token>
const toolkit = await createHolosolLangGraphToolkit({
  includeMcpTools: true,
  // Optional x402 v2 signer for per-call payment when no /s/<token> session is active:
  paymentSigner: async (paymentRequired, ctx) => ({
    x402Version: 2,
    network: ctx.selectedAccept?.network,
    payload: { /* signed x402 v2 payment payload */ },
  }),
});

// 1. Free probe or 5-call read trial across all 14 chains (incl. Robinhood 4663)
const chainId = await toolkit.rpcTool.invoke({ chain: "robinhood", method: "eth_chainId" });

// 2. Claim Zero-SDK plain URL session from any 14-chain deposit
const claimed = await toolkit.claimTool.invoke({
  chain: "solana",
  txSig: "<mainnet-deposit-tx-signature>",
});

// 3. Query live 37-DEX FTL firehose
const feed = await toolkit.ftlTool.invoke({ action: "feed", venue: "meteora-dlmm", limit: 10 });

// 4. Load live MCP tools from https://holosol.xyz/mcp
const mcpTools = await new HolosolMcpLoader().loadTools();
```

### Native `@langchain/core` Adaptation

```ts
import { DynamicStructuredTool } from "@langchain/core/tools";
import { HolosolRpcTool } from "./ts/index.ts";

const lcTool = new HolosolRpcTool().toLangChainTool(DynamicStructuredTool);
```

## Python Quickstart

```python
from holosol_langchain import (
    create_holosol_toolkit,
    HolosolMcpLoader,
)

toolkit = create_holosol_toolkit(include_mcp_tools=True)

# 1. 14-chain RPC (supports x402 v2 payment_signer OR Zero-SDK /s/<token>)
res = toolkit.rpc_tool.invoke({"chain": "base", "method": "eth_chainId"})

# 2. Claim Zero-SDK session token across any of the 14 chains
claimed = toolkit.claim_tool.invoke({
    "chain": "base",
    "tx_hash": "0x...",
})

# 3. Query FTL live LP feed / 37 DEX venues / lp-zap Composer
venues = toolkit.ftl_tool.invoke({"action": "venues"})

# 4. Adapt directly to langchain_core.tools.StructuredTool when installed
# lc_tool = toolkit.rpc_tool.to_langchain_tool()
```

## All 14 Supported Chains

`solana`, `base` (`8453`), `ethereum` (`1`), `arbitrum` (`42161`), `optimism` (`10`), `polygon` (`137`), `avalanche` (`43114`), `bnb` (`56`), `monad` (`143`), `sei` (`1329`), `xlayer` (`196`), `hyperevm` (`999`), `elysium` (`99901`), `robinhood` (`4663` / `0x1237`).

## Running Unit Tests

```bash
# TypeScript (Node 24+ native TS stripping)
node --test ./ts/tests/langchain.test.ts

# TypeScript (Bun)
bun test ./ts/tests/langchain.test.ts

# Python (stdlib unittest)
python3 -m unittest discover -s ./python/tests -v
```

## Install

```bash
# Python:
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=langchain/python"

# TypeScript (local clone):
git clone https://github.com/staccDOTsol/holosol-adapters.git
npm install ./holosol-adapters/langchain
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
