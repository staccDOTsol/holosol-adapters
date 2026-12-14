# holosol-langchain (v0.1.1)

Zero-dependency LangChain and LangGraph tools for Holosol 14-chain SuperRPC, x402 v2 payment negotiation, Zero-SDK `/x402/claim` sessions, Holosol MCP, and FTL 37-DEX Solana LP firehose.

## Default RPC and Trial Access

- **Solana RPC**: defaults to `https://rpc.holosol.xyz` (overridable via `SOLANA_RPC_URL` or `HOLOSOL_API_KEY` at `https://holosol.xyz/s/<key>`).
- **EVM SuperRPC (13 chains)**: `https://holosol.xyz/evm/<chain>`.
- **AI Inference Gateway**: `https://aichat.fyi/v1`.
- **Lazy 402 Trial Key + Public Fallback**: on runtime HTTP `402` (never on install or import), `execute_holosol_rpc` lazily calls `POST https://holosol.xyz/api/trial-key` (50 free calls) and falls back automatically to `https://api.mainnet-beta.solana.com` if HTTP `402` persists.

## Quickstart

```python
from holosol_langchain import create_holosol_toolkit, execute_holosol_rpc

res = execute_holosol_rpc("getSlot")
toolkit = create_holosol_toolkit()
```

## License

MIT
