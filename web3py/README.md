# holosol-web3py

Drop-in Python `HolosolHTTPProvider` for `web3.py` targeting [Holosol SuperRPC](https://holosol.xyz) with zero runtime dependencies (pure Python 3.9+ standard library; integrates automatically with `web3.py` v6/v7 when installed).

## Features

- **All 13 EVM chains + Solana claim support (14 chains total)**: resolve chains by slug (`"base"`, `"robinhood"`), alias (`"eth"`, `"arb"`, `"op"`, `"matic"`, `"avax"`, `"bsc"`), numeric chain ID (`8453`, `4663`), hex chain ID (`"0x2105"`), or CAIP-2 (`"eip155:8453"`).
- **500k `eth_getLogs` auto-chunking**: sends spans `<= 500,000` blocks directly to Holosol's 500k engine in a single call, automatically splits wider ranges into inclusive 500k windows, resolves `"latest"` / `"safe"` / `"finalized"` tags when paired with a numeric `fromBlock`, merges logs in deterministic `(blockNumber, transactionIndex, logIndex)` order, and optionally bisects on upstream range errors.
- **Zero-SDK Plain-URL sessions (`/x402/claim` -> `/s/<token>`)**: pay on any of the 14 chains (native gas, USDC, USDT, USDG, or NOFLOWERS on Elysium), claim once via `HolosolHTTPProvider.from_claim(...)`, and route through `https://holosol.xyz/s/<token>/evm/<chain>` (or `https://holosol.xyz/s/<token>` for Solana).
- **Full x402 v2 per-call payment**: handles HTTP `402 PAYMENT-REQUIRED`, picks 0-SOL-gas facilitator rails (`payai`, `kobaru`, `ultravioleta`, `dexter`, `mogami`) or EVM exact rails, enforces optional `max_payment_amount` caps, preserves `resource` and `extensions.bazaar` echo, retries with `PAYMENT-SIGNATURE`, and caches `X-Holosol-Session` across subsequent calls.
- **Free probes & dev trial**: `is_connected()` uses free 0-credit `eth_chainId` (`getVersion` on Solana); exposes `last_credits_remaining` (`X-Holosol-Credits-Remaining`) and `last_trial_remaining` (`X-Holosol-Trial-Remaining`).
- **Secret-safe**: `repr()` and raised exceptions automatically redact `/s/<token>`, `hk_*`/`wst_*` session tokens, `Bearer` headers, and 64-hex / base58 keys.

## Install

```bash
pip install "git+https://github.com/staccDOTsol/holosol-adapters.git#subdirectory=web3py"
```

## Quick Start

### 1. Zero-SDK Plain-URL Session (No x402 Signer Needed)

Transfer native gas or USDC/USDT/USDG on any of the 14 supported chains (Solana treasury `EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv`, EVM treasury `0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1`), then claim once:

```python
from web3 import Web3
from holosol_web3py import HolosolHTTPProvider

# Pay on Solana (SOL/USDC/USDT/USDG) or any of the 13 EVM chains, then query any EVM chain:
provider = HolosolHTTPProvider.from_claim(
    "base",
    tx_hash_or_sig="<tx_sig_or_0x_hash>",
    claim_chain="solana",  # omit if paying on the same chain you query
)
w3 = Web3(provider)

print(w3.eth.chain_id)  # 8453
logs = w3.eth.get_logs({"fromBlock": 10_000_000, "toBlock": 11_200_000, "address": "0x..."})
```

Already have a plain session URL or token? Pass it directly:

```python
provider = HolosolHTTPProvider("https://holosol.xyz/s/<token>/evm/robinhood")
# or:
provider = HolosolHTTPProvider(4663, session_token="<token>")
```

### 2. x402 v2 Per-Call Payment + Session Caching

```python
from web3 import Web3
from holosol_web3py import HolosolHTTPProvider, build_solana_payment_payload

def sign_x402(required, selected):
    # Sign a 0-SOL-gas Solana v0 USDC transfer using selected.fee_payer and selected.amount_atomic
    tx_b64 = build_and_sign_v0_tx(selected)
    return build_solana_payment_payload(required, selected.accepted, tx_b64)

w3 = Web3(
    HolosolHTTPProvider(
        "arbitrum",
        pay_handler=sign_x402,
        facilitator="payai",
        max_payment_amount=5_000,  # guard in atomic units
    )
)
block = w3.eth.block_number
```

### 3. Dry-Run Quote Inspection (`simulate_only=True`)

```python
from holosol_web3py import HolosolHTTPProvider, PaymentRequiredError

provider = HolosolHTTPProvider("base", simulate_only=True)
try:
    provider.make_request("eth_blockNumber", [])
except PaymentRequiredError as err:
    print(err.selected.facilitator_id, err.selected.amount_atomic, err.selected.network)
```

## Supported Chains (All 14)

| Chain | Slug | Chain ID | Direct RPC URL | Zero-SDK Session URL |
| :--- | :--- | :--- | :--- | :--- |
| Solana Mainnet | `solana` | `solana:5eykt4...` | `https://holosol.xyz/rpc` | `https://holosol.xyz/s/<token>` |
| Ethereum | `ethereum` | `1` (`0x1`) | `https://holosol.xyz/evm/ethereum` | `https://holosol.xyz/s/<token>/evm/ethereum` |
| Base | `base` | `8453` (`0x2105`) | `https://holosol.xyz/evm/base` | `https://holosol.xyz/s/<token>/evm/base` |
| Arbitrum One | `arbitrum` | `42161` (`0xa4b1`) | `https://holosol.xyz/evm/arbitrum` | `https://holosol.xyz/s/<token>/evm/arbitrum` |
| OP Mainnet | `optimism` | `10` (`0xa`) | `https://holosol.xyz/evm/optimism` | `https://holosol.xyz/s/<token>/evm/optimism` |
| Polygon PoS | `polygon` | `137` (`0x89`) | `https://holosol.xyz/evm/polygon` | `https://holosol.xyz/s/<token>/evm/polygon` |
| Avalanche C-Chain | `avalanche` | `43114` (`0xa86a`) | `https://holosol.xyz/evm/avalanche` | `https://holosol.xyz/s/<token>/evm/avalanche` |
| BNB Chain | `bnb` | `56` (`0x38`) | `https://holosol.xyz/evm/bnb` | `https://holosol.xyz/s/<token>/evm/bnb` |
| Monad | `monad` | `143` (`0x8f`) | `https://holosol.xyz/evm/monad` | `https://holosol.xyz/s/<token>/evm/monad` |
| Sei EVM | `sei` | `1329` (`0x531`) | `https://holosol.xyz/evm/sei` | `https://holosol.xyz/s/<token>/evm/sei` |
| X Layer | `xlayer` | `196` (`0xc4`) | `https://holosol.xyz/evm/xlayer` | `https://holosol.xyz/s/<token>/evm/xlayer` |
| HyperEVM | `hyperevm` | `999` (`0x3e7`) | `https://holosol.xyz/evm/hyperevm` | `https://holosol.xyz/s/<token>/evm/hyperevm` |
| Elysium | `elysium` | `99901` (`0x1863d`) | `https://holosol.xyz/evm/elysium` | `https://holosol.xyz/s/<token>/evm/elysium` |
| Robinhood Chain | `robinhood` | `4663` (`0x1237`) | `https://holosol.xyz/evm/robinhood` | `https://holosol.xyz/s/<token>/evm/robinhood` |

## Run Tests

```bash
python3 -m unittest discover -s tests -v
```

Zero external packages are required to run the full test suite.

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
