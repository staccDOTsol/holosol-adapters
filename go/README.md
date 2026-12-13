# Holosol SuperRPC Go Adapter (`holosol`)

Zero-dependency Go `net/http.RoundTripper` (`holosol.NewTransport()`) and client toolkit for [Holosol SuperRPC](https://holosol.xyz) across Solana Mainnet and all 13 EVM chains. Plugs directly into `go-ethereum/ethclient`, `solana-go/rpc`, and stock `net/http` clients with support for both **x402 v2** per-call auto-pay and **Zero-SDK `/x402/claim` -> `/s/<token>`** plain session URLs.

- **Zero external dependencies**: Go stdlib only (`go.mod` has no `require` directives).
- **All 14 chains**: Solana Mainnet + Ethereum, Base, Arbitrum, Optimism, Polygon, Avalanche, BNB, Monad, Sei, X Layer, HyperEVM, Elysium, and Robinhood Chain (`4663`).
- **Dual auth & automatic 402 recovery**: Rewrites `/rpc` and `/evm/<chain>` to `/s/<token>` automatically (or uses `Authorization: Bearer` / `X-Holosol-Session` headers), refreshes exhausted sessions via `WithSessionRefresher`, and signs x402 v2 `PAYMENT-REQUIRED` -> `PAYMENT-SIGNATURE` -> `PAYMENT-RESPONSE` retries via `WithPayHandler`.
- **100x+ limits ready**: Buffers up to 16 MiB (configurable) for replay of 500-item JSON-RPC batches, 10k `getMultipleAccounts`, 10k `getSignaturesForAddress`, 5M-slot `getBlocks`, and 500k-block `eth_getLogs`.
- **Concurrency and secret hygiene**: Safe for concurrent goroutines (`go test -race ./...`) and redacts `/s/<token>` in all error strings.

## Install

```bash
go get github.com/staccDOTsol/holosol-adapters/go@main
```

## Quickstart

### 1. Plug into `go-ethereum/ethclient` (all 13 EVM chains)

```go
package main

import (
	"context"
	"fmt"
	"os"

	"github.com/ethereum/go-ethereum/ethclient"
	gethrpc "github.com/ethereum/go-ethereum/rpc"
	holosol "github.com/staccDOTsol/holosol-adapters/go"
)

func main() {
	ctx := context.Background()

	hc := holosol.NewHTTPClient(
		// Optional: Zero-SDK session token minted via POST /x402/claim
		holosol.WithSessionToken(os.Getenv("HOLOSOL_SESSION_TOKEN")),
		// Optional: automatic x402 v2 per-call payment when unpaid or exhausted
		// holosol.WithPayHandler(myX402Signer),
	)

	rpcClient, err := gethrpc.DialOptions(
		ctx,
		holosol.MustChainURL("base"), // ethereum, base, arbitrum, optimism, polygon, avalanche, bnb, monad, sei, xlayer, hyperevm, elysium, robinhood
		gethrpc.WithHTTPClient(hc),
	)
	if err != nil {
		panic(err)
	}
	client := ethclient.NewClient(rpcClient)
	defer client.Close()

	chainID, err := client.ChainID(ctx)
	if err != nil {
		panic(err)
	}
	fmt.Println("Chain ID:", chainID)
}
```

### 2. Plug into `solana-go/rpc`

```go
package main

import (
	"context"
	"fmt"
	"os"

	solrpc "github.com/gagliardetto/solana-go/rpc"
	"github.com/gagliardetto/solana-go/rpc/jsonrpc"
	holosol "github.com/staccDOTsol/holosol-adapters/go"
)

func main() {
	ctx := context.Background()

	hc := holosol.NewHTTPClient(
		holosol.WithSessionToken(os.Getenv("HOLOSOL_SESSION_TOKEN")),
		// holosol.WithPayHandler(myX402Signer),
	)

	client := solrpc.NewWithCustomRPCClient(
		jsonrpc.NewClientWithOpts(
			holosol.MustChainURL("solana"),
			&jsonrpc.RPCClientOpts{HTTPClient: hc},
		),
	)

	ver, err := client.GetVersion(ctx)
	if err != nil {
		panic(err)
	}
	fmt.Println("Solana core:", ver.SolanaCore)
}
```

### 3. Zero-SDK `/x402/claim` -> `/s/<token>` Plain URLs

Send native gas (`SOL`, `ETH`, `POL`, `AVAX`, `BNB`, `MON`, `SEI`, `OKB`, `HYPE`, `ELS`) or `USDC`/`USDT`/`USDG`/`NOFLOWERS` on any of the 14 chains to the treasury from `GET https://holosol.xyz/x402/claim`, then mint one universal session token:

```go
tr := holosol.NewTransport()
claimed, err := tr.ClaimAndUse(ctx, holosol.ClaimRequest{
	Chain: "base",       // or "solana" with TxSig
	TxHash: "0x...",     // confirmed deposit tx hash
})
if err != nil {
	panic(err)
}

// One universal token works on Solana AND all 13 EVM chains:
solURL, _ := claimed.URLForChain("solana")   // https://holosol.xyz/s/<token>
arbURL, _ := claimed.URLForChain("arbitrum") // https://holosol.xyz/s/<token>/evm/arbitrum
```

Plain `/s/<token>` URLs also work directly in unmodified `ethclient.Dial(arbURL)` and `solrpc.New(solURL)` without any custom transport.

### 4. x402 v2 Per-Call Auto-Pay & Automatic Session Reuse

When `WithPayHandler` is configured, `holosol.Transport` handles HTTP `402` transparently:

1. Decodes base64/base64url `PAYMENT-REQUIRED` (or JSON body fallback).
2. Picks the best rail from `accepts[]` using `RailSelector` (default facilitator ranking: PayAI, Kobaru, Ultravioleta, Dexter, Mogami, holosol-native; prefers zero-SOL-gas facilitator rails and enforces `MaxAmountAtomic`).
3. Calls your `PayHandler(ctx, paymentRequired, selectedRail)` to produce a `PaymentPayload`.
4. Replays the exact JSON-RPC request body with `PAYMENT-SIGNATURE: <base64(PaymentPayload)>`.
5. Decodes `PAYMENT-RESPONSE` and caches any returned `sessionToken` automatically so subsequent calls reuse `/s/<sessionToken>` with zero extra 402 round-trips.

If a `/s/<token>` session runs out of credits later, configure `WithSessionRefresher` to top up via `ClaimSession` or let `WithPayHandler` strip the stale `/s/<token>` prefix and pay per-call cleanly.

## All 14 Supported Chains

| Chain | Slug | CAIP-2 | Standard RPC Path | Plain Session Path | Free Probe |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Solana Mainnet | `solana` | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` | `/rpc` | `/s/<token>` | `getVersion` |
| Ethereum | `ethereum` | `eip155:1` | `/evm/ethereum` | `/s/<token>/evm/ethereum` | `eth_chainId` |
| Base | `base` | `eip155:8453` | `/evm/base` | `/s/<token>/evm/base` | `eth_chainId` |
| Arbitrum One | `arbitrum` | `eip155:42161` | `/evm/arbitrum` | `/s/<token>/evm/arbitrum` | `eth_chainId` |
| OP Mainnet | `optimism` | `eip155:10` | `/evm/optimism` | `/s/<token>/evm/optimism` | `eth_chainId` |
| Polygon PoS | `polygon` | `eip155:137` | `/evm/polygon` | `/s/<token>/evm/polygon` | `eth_chainId` |
| Avalanche C-Chain | `avalanche` | `eip155:43114` | `/evm/avalanche` | `/s/<token>/evm/avalanche` | `eth_chainId` |
| BNB Chain | `bnb` | `eip155:56` | `/evm/bnb` | `/s/<token>/evm/bnb` | `eth_chainId` |
| Monad | `monad` | `eip155:143` | `/evm/monad` | `/s/<token>/evm/monad` | `eth_chainId` |
| Sei EVM | `sei` | `eip155:1329` | `/evm/sei` | `/s/<token>/evm/sei` | `eth_chainId` |
| X Layer | `xlayer` | `eip155:196` | `/evm/xlayer` | `/s/<token>/evm/xlayer` | `eth_chainId` |
| HyperEVM | `hyperevm` | `eip155:999` | `/evm/hyperevm` | `/s/<token>/evm/hyperevm` | `eth_chainId` |
| Elysium | `elysium` | `eip155:99901` | `/evm/elysium` | `/s/<token>/evm/elysium` | `eth_chainId` |
| Robinhood Chain | `robinhood` | `eip155:4663` | `/evm/robinhood` | `/s/<token>/evm/robinhood` | `eth_chainId` |

## Testing

```bash
go test -v -race ./...
go vet ./...
```

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)
