# Holosol A2A Agent Card + CrewAI & AutoGen Adapter (Python)

Zero-dependency Python A2A Agent Card auto-discovery client plus drop-in CrewAI and AutoGen (v0.4 and AG2/v0.2) tools for [Holosol SuperRPC](https://holosol.xyz).

## Features

- **A2A Agent Card Auto-Discovery**: Fetches and caches `https://holosol.xyz/.well-known/agent-card.json` (with automatic fallback to `/.well-known/agent.json`) plus `/.well-known/x402.json`.
- **All 14 Holosol Chains**: Solana Mainnet plus 13 EVM chains (`base`, `ethereum`, `arbitrum`, `optimism`, `polygon`, `avalanche`, `bnb`, `monad`, `sei`, `xlayer`, `hyperevm`, `elysium`, `robinhood` 4663). Resolves chain slugs, aliases (`sol`, `eth`, `arb`, `op`, `matic`, `bsc`, `rh`), CAIP-2 IDs (`eip155:4663`), and numeric/hex chain IDs.
- **Zero-SDK Plain-URL Sessions (`/x402/claim` -> `/s/<token>`)**: Claims universal session URLs across all 14 chains (native gas, `USDC`, `USDT`, `USDG`, or `NOFLOWERS` on Elysium) and automatically routes calls via `https://holosol.xyz/s/<token>` (Solana) and `https://holosol.xyz/s/<token>/evm/<chain>` (all 13 EVM chains).
- **Full x402 v2 Support**: Decodes base64 `PAYMENT-REQUIRED` headers, invokes your `payment_signer`, retries with `PAYMENT-SIGNATURE`, decodes `PAYMENT-RESPONSE`, and caches any returned `sessionToken`.
- **100x+ Uncapped Methods & Live Cost Estimator**: Built-in helpers and credit/USD estimators for `getMultipleAccounts` (10k), `getSignatureStatuses` (10k), `getSignaturesForAddress` (10k), `getBlocks` (5M), `eth_getLogs` (500k across 13 EVM chains), and JSON-RPC batches (500 items).
- **CrewAI + AutoGen Ready**: Uses native `crewai.tools.BaseTool` and `autogen_core.tools.FunctionTool` when installed, and degrades cleanly to zero-dependency shims when not installed.

## Install

```bash
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=a2a-crewai"
```

## Quickstart

### 1. A2A Agent Card Auto-Discovery + Zero-SDK `/x402/claim`

```python
from holosol_a2a import HolosolA2AClient

client = HolosolA2AClient()
card = client.discover()  # GET https://holosol.xyz/.well-known/agent-card.json
print(card.name, len(card.chains), "chains")

# Free zero-cost probe on any chain
print(client.probe_chain("robinhood").result)  # "0x1237"

# Claim a Zero-SDK session after sending SOL/USDC/USDT/USDG (or EVM native/stables)
session = client.claim_session("solana", "<your-mainnet-tx-signature>")
print("Solana URL:", session.solana_url)                # https://holosol.xyz/s/<token>
print("Base URL:", session.url_for_chain("base"))       # https://holosol.xyz/s/<token>/evm/base

# Subsequent RPC calls automatically use the plain /s/<token> URL across all 14 chains
logs = client.eth_get_logs("base", from_block=0x1000000, to_block=0x10061A8)
print(logs.credits_remaining, len(logs.result))
```

### 2. x402 v2 Automatic Per-Call Payment

```python
from holosol_a2a import HolosolA2AClient, PaymentRequiredDetails

def sign_x402(details: PaymentRequiredDetails, ctx: dict) -> dict:
    # Inspect details.accepts and return a signed x402 v2 payment payload dict or base64 string
    return {"x402Version": 2, "scheme": "exact", "payload": {"signature": "..."}}

client = HolosolA2AClient(payment_signer=sign_x402)
resp = client.rpc_call("solana", "getSlot", [])
print(resp.result, resp.payment_response)
```

### 3. CrewAI Integration

```python
from holosol_a2a import HolosolA2AClient, get_crewai_tools

client = HolosolA2AClient()
tools = get_crewai_tools(client=client)
# Tools share one client: calling holosol_claim_session unlocks /s/<token> for holosol_rpc_call.
# Attach directly to crewai.Agent(role="On-Chain Analyst", ..., tools=tools)
```

### 4. AutoGen (v0.4 and AG2/v0.2) Integration

```python
from holosol_a2a import HolosolAutoGenToolkit

toolkit = HolosolAutoGenToolkit()

# AutoGen v0.4:
function_tools = toolkit.as_function_tools()

# AutoGen v0.2 / AG2:
# toolkit.register_with_agents(caller_agent=assistant, executor_agent=user_proxy)

# OpenAI tool schemas + manual dispatch:
schemas = toolkit.as_openai_schemas()
output_json = toolkit.dispatch_tool_call("holosol_discover", {"force_refresh": False})
```

## Running Tests

Offline unit tests (zero network, zero third-party deps):

```bash
python3 -m unittest discover -s tests -v
```

Optional live contract smoke test against `https://holosol.xyz`:

```bash
HOLOSOL_LIVE_TESTS=1 python3 -m unittest discover -s tests -v
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
