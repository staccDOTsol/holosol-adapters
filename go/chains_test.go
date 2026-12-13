package holosol_test

import (
	"testing"

	holosol "github.com/staccDOTsol/holosol-adapters/go"
)

func TestAll14ChainsAndURLs(t *testing.T) {
	all := holosol.AllChains()
	if len(all) != 14 {
		t.Fatalf("expected 14 chains, got %d", len(all))
	}
	evms := holosol.EVMChains()
	if len(evms) != 13 {
		t.Fatalf("expected 13 EVM chains, got %d", len(evms))
	}

	expectedSlugs := []string{
		"solana",
		"ethereum", "base", "arbitrum", "optimism", "polygon",
		"avalanche", "bnb", "monad", "sei", "xlayer",
		"hyperevm", "elysium", "robinhood",
	}
	seen := make(map[string]bool, len(all))
	for _, c := range all {
		seen[c.Slug] = true
		u, err := holosol.ChainURL(c.Slug)
		if err != nil {
			t.Fatalf("ChainURL(%q): %v", c.Slug, err)
		}
		if c.Family == holosol.ChainFamilySolana {
			if u != "https://holosol.xyz/rpc" {
				t.Fatalf("unexpected solana URL: %s", u)
			}
			if c.FreeProbeMethod != "getVersion" {
				t.Fatalf("unexpected solana free probe: %s", c.FreeProbeMethod)
			}
		} else {
			want := "https://holosol.xyz/evm/" + c.Slug
			if u != want {
				t.Fatalf("ChainURL(%q) = %q, want %q", c.Slug, u, want)
			}
			if c.ChainID == 0 || c.ChainIDHex == "" || c.FreeProbeMethod != "eth_chainId" {
				t.Fatalf("incomplete EVM spec for %q: %+v", c.Slug, c)
			}
		}
	}
	for _, slug := range expectedSlugs {
		if !seen[slug] {
			t.Fatalf("missing expected chain %q", slug)
		}
	}
}

func TestChainAliasesAndSessionURLs(t *testing.T) {
	aliases := map[string]string{
		"sol":          "solana",
		"eth":          "ethereum",
		"1":            "ethereum",
		"8453":         "base",
		"eip155:8453":  "base",
		"arb":          "arbitrum",
		"42161":        "arbitrum",
		"op":           "optimism",
		"matic":        "polygon",
		"avax":         "avalanche",
		"bsc":          "bnb",
		"mon":          "monad",
		"1329":         "sei",
		"okb":          "xlayer",
		"hype":         "hyperevm",
		"els":          "elysium",
		"4663":         "robinhood",
		"0x1237":       "robinhood",
		"eip155:4663":  "robinhood",
		"eip155:99901": "elysium",
	}
	for alias, wantSlug := range aliases {
		spec, ok := holosol.LookupChain(alias)
		if !ok {
			t.Fatalf("LookupChain(%q) returned false", alias)
		}
		if spec.Slug != wantSlug {
			t.Fatalf("LookupChain(%q) = %q, want %q", alias, spec.Slug, wantSlug)
		}
	}

	solURL, err := holosol.SessionURL("hs_tok123", "solana")
	if err != nil || solURL != "https://holosol.xyz/s/hs_tok123" {
		t.Fatalf("SessionURL(solana) = %q, err=%v", solURL, err)
	}
	baseURL, err := holosol.SessionURL("hs_tok123", "8453", "https://edge.example.com/")
	if err != nil || baseURL != "https://edge.example.com/s/hs_tok123/evm/base" {
		t.Fatalf("SessionURL(base) = %q, err=%v", baseURL, err)
	}

	allURLs, err := holosol.AllSessionURLs("hs_tok123")
	if err != nil {
		t.Fatalf("AllSessionURLs: %v", err)
	}
	if len(allURLs) != 14 {
		t.Fatalf("expected 14 session URLs, got %d", len(allURLs))
	}
	if allURLs["robinhood"] != "https://holosol.xyz/s/hs_tok123/evm/robinhood" {
		t.Fatalf("unexpected robinhood session URL: %s", allURLs["robinhood"])
	}

	if _, err := holosol.SessionURL("", "solana"); err == nil {
		t.Fatal("expected error for empty token")
	}
	if _, err := holosol.SessionURL("hs_bad/token", "solana"); err == nil {
		t.Fatal("expected error for token with slash")
	}
	if _, err := holosol.ChainURL("nonexistent-chain"); err == nil {
		t.Fatal("expected error for unknown chain")
	}
}
