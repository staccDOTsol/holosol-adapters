package holosol_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	holosol "github.com/staccDOTsol/holosol-adapters/go"
)

func TestClaimInfoAndSessionMint(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/x402/claim" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"endpoint":             "POST https://holosol.xyz/x402/claim",
				"description":          "Zero-SDK 14-Chain Plain-URL Session Minter",
				"liveUsdPerCredit":     0.00005,
				"creditsPerUsd":        20000,
				"freeTrialReadsPer10m": 5,
			})
		case http.MethodPost:
			var in holosol.ClaimRequest
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "invalid JSON"})
				return
			}
			if in.TxSig == "bad_sig" {
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]any{
					"ok":     false,
					"status": 400,
					"code":   "TX_NOT_FOUND",
					"error":  "tx not confirmed for /s/hs_should_redact",
				})
				return
			}
			tok := "hs_minted_001"
			if in.TopUpToken != "" {
				tok = in.TopUpToken
			}
			evmURLs := make(map[string]string, 13)
			for _, c := range holosol.EVMChains() {
				evmURLs[c.Slug] = "https://holosol.xyz/s/" + tok + "/evm/" + c.Slug
			}
			_ = json.NewEncoder(w).Encode(holosol.ClaimResponse{
				OK:               true,
				Chain:            in.Chain,
				TxSig:            in.TxSig,
				TxHash:           in.TxHash,
				AssetSymbol:      "USDC",
				USDCredited:      5.0,
				LiveUSDPerCredit: 0.00005,
				CreditsMinted:    100000,
				CreditsRemaining: 100000,
				Token:            tok,
				RPCURL:           "https://holosol.xyz/s/" + tok,
				EVMURLs:          evmURLs,
				TopUpEndpoint:    "https://holosol.xyz/x402/claim",
			})
		}
	}))
	defer srv.Close()

	cc := holosol.NewClaimClient(srv.URL)
	cc.HTTPClient = srv.Client()

	info, err := cc.Info(context.Background())
	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}
	if info.CreditsPerUSD != 20000 || info.FreeTrialReadsPer10m != 5 {
		t.Fatalf("unexpected ClaimInfo: %+v", info)
	}

	// Solana deposit claim
	solRes, err := cc.Claim(context.Background(), holosol.ClaimRequest{
		Chain: "sol",
		TxSig: "5abcSolSig",
	})
	if err != nil {
		t.Fatalf("solana Claim failed: %v", err)
	}
	if solRes.Token != "hs_minted_001" || solRes.CreditsMinted != 100000 {
		t.Fatalf("unexpected ClaimResponse: %+v", solRes)
	}
	arbURL, err := solRes.URLForChain("42161")
	if err != nil || arbURL != "https://holosol.xyz/s/hs_minted_001/evm/arbitrum" {
		t.Fatalf("URLForChain(42161) = %q, err=%v", arbURL, err)
	}

	// EVM top-up claim (e.g. Base deposit)
	topUpRes, err := cc.Claim(context.Background(), holosol.ClaimRequest{
		Chain:      "8453",
		TxHash:     "0xdeadbeef",
		TopUpToken: "hs_existing_99",
	})
	if err != nil {
		t.Fatalf("evm top-up Claim failed: %v", err)
	}
	if topUpRes.Chain != "base" || topUpRes.Token != "hs_existing_99" {
		t.Fatalf("unexpected top-up response: %+v", topUpRes)
	}

	// Structured error + token redaction
	_, err = cc.Claim(context.Background(), holosol.ClaimRequest{
		Chain: "solana",
		TxSig: "bad_sig",
	})
	var ce *holosol.ClaimError
	if !errors.As(err, &ce) {
		t.Fatalf("expected *ClaimError, got %T (%v)", err, err)
	}
	if ce.Code != "TX_NOT_FOUND" || ce.Status != 400 {
		t.Fatalf("unexpected ClaimError: %+v", ce)
	}
	if strings.Contains(ce.Error(), "hs_should_redact") || !strings.Contains(ce.Error(), "/s/[REDACTED]") {
		t.Fatalf("expected session token redaction in error string, got %q", ce.Error())
	}
}

func TestTransportClaimAndUse(t *testing.T) {
	var seenPaths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenPaths = append(seenPaths, r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/x402/claim" {
			_ = json.NewEncoder(w).Encode(holosol.ClaimResponse{
				OK:               true,
				Chain:            "solana",
				Token:            "hs_claimed_777",
				RPCURL:           "https://holosol.xyz/s/hs_claimed_777",
				CreditsMinted:    50000,
				CreditsRemaining: 50000,
			})
			return
		}
		if r.URL.Path == "/s/hs_claimed_777" || r.URL.Path == "/s/hs_claimed_777/evm/base" {
			w.Header().Set(holosol.HeaderCreditsRemaining, "49998")
			_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":"0x2105"}`))
			return
		}
		w.WriteHeader(http.StatusPaymentRequired)
	}))
	defer srv.Close()

	tr := holosol.NewTransport(holosol.WithBaseTransport(srv.Client().Transport))
	res, err := tr.ClaimAndUse(context.Background(), holosol.ClaimRequest{
		Chain: "solana",
		TxSig: "5validSig",
	}, srv.URL)
	if err != nil {
		t.Fatalf("ClaimAndUse failed: %v", err)
	}
	if res.Token != "hs_claimed_777" || tr.SessionToken() != "hs_claimed_777" {
		t.Fatalf("expected cached token hs_claimed_777, got %q", tr.SessionToken())
	}

	rpcBase := holosol.NewRPCClientWithEndpoint(srv.URL+"/evm/base", holosol.WithBaseTransport(tr))
	var chainID string
	if err := rpcBase.Call(context.Background(), "eth_chainId", nil, &chainID); err != nil {
		t.Fatalf("Base RPC call failed: %v", err)
	}
	if chainID != "0x2105" {
		t.Fatalf("expected chainId 0x2105, got %q", chainID)
	}
	if len(seenPaths) != 2 || seenPaths[1] != "/s/hs_claimed_777/evm/base" {
		t.Fatalf("expected rewritten path /s/hs_claimed_777/evm/base, got %v", seenPaths)
	}
	if tel := tr.LastTelemetry(); !tel.HasCreditsRemain || tel.CreditsRemaining != 49998 {
		t.Fatalf("unexpected telemetry: %+v", tel)
	}
}
