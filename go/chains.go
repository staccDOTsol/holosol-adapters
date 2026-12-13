// Package holosol provides a zero-dependency Go net/http.RoundTripper and client
// toolkit for Holosol SuperRPC (https://holosol.xyz) across Solana Mainnet and
// all 13 supported EVM chains. It plugs directly into go-ethereum/ethclient,
// solana-go/rpc, and any standard net/http client, supporting both x402 v2
// per-call payments and Zero-SDK /x402/claim -> /s/<token> plain session URLs.
package holosol

import (
	"fmt"
	"net/url"
	"strings"
)

const (
	// DefaultBaseURL is the public Holosol SuperRPC edge gateway origin.
	DefaultBaseURL = "https://holosol.xyz"
	// BareMetalRPCURL is the direct Cherry bare-metal Solana RPC endpoint.
	BareMetalRPCURL = "https://rpc.holosol.xyz"
	// DefaultSolanaWSURL is the Holosol Solana WebSocket endpoint.
	DefaultSolanaWSURL = "wss://rpc.holosol.xyz/ws"
	// DefaultYellowstoneGRPCURL is the Holosol Yellowstone gRPC endpoint.
	DefaultYellowstoneGRPCURL = "https://grpc.holosol.xyz:443"

	// ChainFamilySolana identifies the Solana chain family.
	ChainFamilySolana = "solana"
	// ChainFamilyEVM identifies EVM-compatible chains.
	ChainFamilyEVM = "evm"

	// SolanaMainnetCAIP2 is the CAIP-2 identifier for Solana Mainnet.
	SolanaMainnetCAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
	// USDCSolanaMint is the SPL mint address for mainnet USDC on Solana.
	USDCSolanaMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
	// DiscoveryMemo is the canonical Holosol discovery memo string.
	DiscoveryMemo = "holosol.xyz/.well-known/x402.json"
)

// ChainSpec describes a Holosol SuperRPC supported network.
type ChainSpec struct {
	Slug            string
	Name            string
	Family          string
	CAIP2           string
	ChainID         uint64
	ChainIDHex      string
	RPCPath         string
	FreeProbeMethod string
	UncappedMethods []string
}

var orderedChains = []ChainSpec{
	{
		Slug:            "solana",
		Name:            "Solana Mainnet",
		Family:          ChainFamilySolana,
		CAIP2:           SolanaMainnetCAIP2,
		RPCPath:         "/rpc",
		FreeProbeMethod: "getVersion",
		UncappedMethods: []string{
			"getMultipleAccounts(10k)",
			"getSignatureStatuses(10k)",
			"getSignaturesForAddress(10k)",
			"getBlocks(5M)",
			"batch(500)",
		},
	},
	{
		Slug:            "ethereum",
		Name:            "Ethereum",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:1",
		ChainID:         1,
		ChainIDHex:      "0x1",
		RPCPath:         "/evm/ethereum",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "base",
		Name:            "Base",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:8453",
		ChainID:         8453,
		ChainIDHex:      "0x2105",
		RPCPath:         "/evm/base",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "arbitrum",
		Name:            "Arbitrum One",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:42161",
		ChainID:         42161,
		ChainIDHex:      "0xa4b1",
		RPCPath:         "/evm/arbitrum",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "optimism",
		Name:            "OP Mainnet",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:10",
		ChainID:         10,
		ChainIDHex:      "0xa",
		RPCPath:         "/evm/optimism",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "polygon",
		Name:            "Polygon PoS",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:137",
		ChainID:         137,
		ChainIDHex:      "0x89",
		RPCPath:         "/evm/polygon",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "avalanche",
		Name:            "Avalanche C-Chain",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:43114",
		ChainID:         43114,
		ChainIDHex:      "0xa86a",
		RPCPath:         "/evm/avalanche",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "bnb",
		Name:            "BNB Chain",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:56",
		ChainID:         56,
		ChainIDHex:      "0x38",
		RPCPath:         "/evm/bnb",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "monad",
		Name:            "Monad",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:143",
		ChainID:         143,
		ChainIDHex:      "0x8f",
		RPCPath:         "/evm/monad",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "sei",
		Name:            "Sei EVM",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:1329",
		ChainID:         1329,
		ChainIDHex:      "0x531",
		RPCPath:         "/evm/sei",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "xlayer",
		Name:            "X Layer",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:196",
		ChainID:         196,
		ChainIDHex:      "0xc4",
		RPCPath:         "/evm/xlayer",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "hyperevm",
		Name:            "HyperEVM",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:999",
		ChainID:         999,
		ChainIDHex:      "0x3e7",
		RPCPath:         "/evm/hyperevm",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "elysium",
		Name:            "Elysium",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:99901",
		ChainID:         99901,
		ChainIDHex:      "0x1863d",
		RPCPath:         "/evm/elysium",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
	{
		Slug:            "robinhood",
		Name:            "Robinhood Chain",
		Family:          ChainFamilyEVM,
		CAIP2:           "eip155:4663",
		ChainID:         4663,
		ChainIDHex:      "0x1237",
		RPCPath:         "/evm/robinhood",
		FreeProbeMethod: "eth_chainId",
		UncappedMethods: []string{"eth_getLogs(500k)"},
	},
}

var chainsBySlug map[string]ChainSpec
var chainAliases = map[string]string{
	"sol":             "solana",
	"solana-mainnet":  "solana",
	"mainnet-beta":    "solana",
	"eth":             "ethereum",
	"mainnet":         "ethereum",
	"1":               "ethereum",
	"0x1":             "ethereum",
	"eip155:1":        "ethereum",
	"8453":            "base",
	"0x2105":          "base",
	"eip155:8453":     "base",
	"arb":             "arbitrum",
	"arb1":            "arbitrum",
	"42161":           "arbitrum",
	"0xa4b1":          "arbitrum",
	"eip155:42161":    "arbitrum",
	"op":              "optimism",
	"10":              "optimism",
	"0xa":             "optimism",
	"eip155:10":       "optimism",
	"matic":           "polygon",
	"pol":             "polygon",
	"137":             "polygon",
	"0x89":            "polygon",
	"eip155:137":      "polygon",
	"avax":            "avalanche",
	"43114":           "avalanche",
	"0xa86a":          "avalanche",
	"eip155:43114":    "avalanche",
	"bsc":             "bnb",
	"56":              "bnb",
	"0x38":            "bnb",
	"eip155:56":       "bnb",
	"mon":             "monad",
	"143":             "monad",
	"0x8f":            "monad",
	"eip155:143":      "monad",
	"1329":            "sei",
	"0x531":           "sei",
	"eip155:1329":     "sei",
	"okb":             "xlayer",
	"196":             "xlayer",
	"0xc4":            "xlayer",
	"eip155:196":      "xlayer",
	"hype":            "hyperevm",
	"999":             "hyperevm",
	"0x3e7":           "hyperevm",
	"eip155:999":      "hyperevm",
	"els":             "elysium",
	"99901":           "elysium",
	"0x1863d":         "elysium",
	"eip155:99901":    "elysium",
	"4663":            "robinhood",
	"0x1237":          "robinhood",
	"eip155:4663":     "robinhood",
	"robinhood-chain": "robinhood",
}

func init() {
	chainsBySlug = make(map[string]ChainSpec, len(orderedChains))
	for _, c := range orderedChains {
		chainsBySlug[c.Slug] = c
	}
	chainAliases[strings.ToLower(SolanaMainnetCAIP2)] = "solana"
}

// AllChains returns a copy of all 14 supported Holosol chains (Solana + 13 EVM).
func AllChains() []ChainSpec {
	out := make([]ChainSpec, len(orderedChains))
	for i, c := range orderedChains {
		cp := c
		cp.UncappedMethods = append([]string(nil), c.UncappedMethods...)
		out[i] = cp
	}
	return out
}

// EVMChains returns a copy of all 13 supported EVM chains.
func EVMChains() []ChainSpec {
	out := make([]ChainSpec, 0, len(orderedChains)-1)
	for _, c := range orderedChains {
		if c.Family == ChainFamilyEVM {
			cp := c
			cp.UncappedMethods = append([]string(nil), c.UncappedMethods...)
			out = append(out, cp)
		}
	}
	return out
}

// LookupChain resolves a chain slug, ticker alias, numeric chain ID, hex chain ID,
// or CAIP-2 network string to its canonical ChainSpec.
func LookupChain(chain string) (ChainSpec, bool) {
	k := strings.ToLower(strings.TrimSpace(chain))
	if k == "" {
		return ChainSpec{}, false
	}
	if spec, ok := chainsBySlug[k]; ok {
		spec.UncappedMethods = append([]string(nil), spec.UncappedMethods...)
		return spec, true
	}
	if canonical, ok := chainAliases[k]; ok {
		spec := chainsBySlug[canonical]
		spec.UncappedMethods = append([]string(nil), spec.UncappedMethods...)
		return spec, true
	}
	return ChainSpec{}, false
}

func normalizeOrigin(baseURL ...string) string {
	origin := DefaultBaseURL
	if len(baseURL) > 0 && strings.TrimSpace(baseURL[0]) != "" {
		origin = strings.TrimRight(strings.TrimSpace(baseURL[0]), "/")
	}
	return origin
}

// ChainURL returns the standard Holosol RPC URL for any of the 14 chains:
//   - Solana: https://holosol.xyz/rpc
//   - EVM:    https://holosol.xyz/evm/<slug>
func ChainURL(chain string, baseURL ...string) (string, error) {
	spec, ok := LookupChain(chain)
	if !ok {
		return "", fmt.Errorf("holosol: unknown chain %q", chain)
	}
	return normalizeOrigin(baseURL...) + spec.RPCPath, nil
}

// MustChainURL is like ChainURL but panics on an unknown chain identifier.
func MustChainURL(chain string, baseURL ...string) string {
	u, err := ChainURL(chain, baseURL...)
	if err != nil {
		panic(err)
	}
	return u
}

// SessionURL builds a Zero-SDK plain session RPC URL for any of the 14 chains:
//   - Solana: https://holosol.xyz/s/<token>
//   - EVM:    https://holosol.xyz/s/<token>/evm/<slug>
//
// Plain session URLs work directly in unmodified go-ethereum/ethclient,
// solana-go/rpc, cast, solana-cli, and standard HTTP clients without custom headers.
func SessionURL(token, chain string, baseURL ...string) (string, error) {
	tok := strings.TrimSpace(token)
	if tok == "" {
		return "", fmt.Errorf("holosol: session token must not be empty")
	}
	if strings.ContainsAny(tok, "/?# \t\r\n") {
		return "", fmt.Errorf("holosol: session token contains invalid URL characters")
	}
	spec, ok := LookupChain(chain)
	if !ok {
		return "", fmt.Errorf("holosol: unknown chain %q", chain)
	}
	origin := normalizeOrigin(baseURL...)
	escaped := url.PathEscape(tok)
	if spec.Family == ChainFamilySolana {
		return origin + "/s/" + escaped, nil
	}
	return origin + "/s/" + escaped + "/evm/" + spec.Slug, nil
}

// MustSessionURL is like SessionURL but panics if token or chain is invalid.
func MustSessionURL(token, chain string, baseURL ...string) string {
	u, err := SessionURL(token, chain, baseURL...)
	if err != nil {
		panic(err)
	}
	return u
}

// AllSessionURLs returns a map from canonical chain slug (all 14 chains) to its
// Zero-SDK plain session URL for the given token.
func AllSessionURLs(token string, baseURL ...string) (map[string]string, error) {
	out := make(map[string]string, len(orderedChains))
	for _, c := range orderedChains {
		u, err := SessionURL(token, c.Slug, baseURL...)
		if err != nil {
			return nil, err
		}
		out[c.Slug] = u
	}
	return out, nil
}
