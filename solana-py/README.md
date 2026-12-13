# holosol-solana (`solana-py` & `solders` adapter)

Drop-in Python `HolosolSolanaClient` and `AsyncHolosolSolanaClient` for [Holosol SuperRPC](https://holosol.xyz) with:

- **100x+ uncapped Solana RPC limits**: `get_multiple_accounts` up to `10,000` pubkeys in 1 RPC call (with automatic ordered chunking above `10,000`), `get_signature_statuses` up to `10,000`, `get_signatures_for_address` up to `limit=10,000`, `get_blocks` up to `5,000,000` slots, and JSON-RPC `batch` up to `500` calls.
- **Zero-SDK Plain URLs (`/x402/claim` -> `/s/<token>`) across all 14 chains**: Send native gas or `USDC`/`USDT`/`USDG` (`NOFLOWERS` on Elysium) on Solana or any of the 13 EVM chains, claim once via `POST https://holosol.xyz/x402/claim`, and receive a universal plain session URL working across `https://holosol.xyz/s/<token>` (Solana) and `https://holosol.xyz/s/<token>/evm/<chain>` (all 13 EVM chains, including Robinhood `4663`).
- **x402 v2 Auto-Pay + Session Reuse**: Parses HTTP `402` `PAYMENT-REQUIRED` headers, selects PayAI / Kobaru / Ultravioleta / Dexter / Mogami / Holosol-native rails, echoes `resource` and `extensions.bazaar`, retries with `PAYMENT-SIGNATURE`, caches `sessionToken` from `PAYMENT-RESPONSE`, and refreshes automatically when credits run out.
- **Native `solders` + `solana-py` compatibility**: Accepts `solders.pubkey.Pubkey`, `Signature`, `CommitmentLevel`, and `solders.rpc.requests.*`; returns typed `solders.rpc.responses.*` when `solders` is installed (or lightweight `RpcResponse` with zero third-party deps). Also ships `HolosolHttpxTransport`, `AsyncHolosolHttpxTransport`, and `attach_to_solana_client()` for existing `solana.rpc.api.Client` / `AsyncClient` instances.

## Supported Chains (14)

| Family | Slugs / Aliases | Direct x402 URL | Zero-SDK Plain URL |
| :--- | :--- | :--- | :--- |
| Solana | `solana` (`sol`) | `https://holosol.xyz/rpc` | `https://holosol.xyz/s/<token>` |
| EVM (13) | `ethereum` (`1`), `base` (`8453`), `arbitrum` (`42161`), `optimism` (`10`), `polygon` (`137`), `avalanche` (`43114`), `bnb` (`56`), `monad` (`143`), `sei` (`1329`), `xlayer` (`196`), `hyperevm` (`999`), `elysium` (`99901`), `robinhood` (`4663`) | `https://holosol.xyz/evm/<chain>` | `https://holosol.xyz/s/<token>/evm/<chain>` |

## Install

```bash
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=solana-py"
```

## Quickstart

### 1. Zero-SDK Plain URL (`/x402/claim` -> `/s/<token>`)

```python
from solders.pubkey import Pubkey
from holosol_solana import HolosolSolanaClient

# Send SOL/USDC/USDT/USDG to EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv
# (or native/stablecoin on any of 13 EVM chains to 0x8A193833B5a78DB53E70e3a4a4f9bbb5975F3FC1)
with HolosolSolanaClient.from_claim("solana", "<your_tx_sig>") as client:
    # Single RPC request for 10,000 pubkeys
    resp = client.get_multiple_accounts(pubkeys_10k)
    print("slot:", resp.context.slot, "accounts:", len(resp.value))

    # Same claimed session works across all 13 EVM chains
    rh_chain_id = client.call_evm("robinhood", "eth_chainId")
    print("robinhood chainId:", rh_chain_id)
```

Or pass an already-claimed `/s/<token>` URL directly:

```python
from holosol_solana import HolosolSolanaClient

client = HolosolSolanaClient("https://holosol.xyz/s/<token>")
print(client.get_slot().value)
```

### 2. Async Client + x402 v2 Auto-Pay

```python
import asyncio
from holosol_solana import AsyncHolosolSolanaClient, build_payment_payload

async def sign_x402_tx(required: dict, selected) -> dict:
    # Build and sign a Solana v0 tx for selected.amount_atomic to selected.accepted["payTo"]
    signed_tx_b64 = await my_wallet_sign(selected)
    return build_payment_payload(required, selected, signed_tx_b64)

async def main() -> None:
    async with AsyncHolosolSolanaClient(
        pay_handler=sign_x402_tx,
        facilitator="payai",
        asset="usdc",
    ) as client:
        resp = await client.get_multiple_accounts(pubkeys_10k)
        print("fetched:", len(resp.value), "credits left:", client.last_telemetry.credits_remaining)

asyncio.run(main())
```

### 3. Attach to an Existing `solana-py` `Client` or `AsyncClient`

```python
from solana.rpc.api import Client
from holosol_solana import attach_to_solana_client

client = Client("https://holosol.xyz/rpc")
attach_to_solana_client(client, session_token="<token>", use_session_url=True)
```

## Running Tests

```bash
python3 -m unittest discover -s tests -v
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
