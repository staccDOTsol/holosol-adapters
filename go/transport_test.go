package holosol_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	holosol "github.com/staccDOTsol/holosol-adapters/go"
)

func samplePaymentRequired() holosol.PaymentRequired {
	return holosol.PaymentRequired{
		X402Version: 2,
		Resource: map[string]any{
			"url":         "https://holosol.xyz/rpc",
			"serviceName": "Holosol x402 SuperRPC",
		},
		Accepts: []holosol.PaymentRequirements{
			{
				Scheme:  "exact",
				Network: "eip155:8453",
				Amount:  "100",
				Asset:   "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
				PayTo:   "0x8A193833B5a78dB53E70e3a4a4f9bbb5975F3FC1",
				Extra: map[string]any{
					"facilitator": "https://facilitator.payai.network",
					"symbol":      "USDC",
					"decimals":    6,
				},
			},
			{
				Scheme:  "exact",
				Network: holosol.SolanaMainnetCAIP2,
				Amount:  "100",
				Asset:   holosol.USDCSolanaMint,
				PayTo:   "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
				Extra: map[string]any{
					"facilitator": "https://facilitator.kobaru.io",
					"feePayer":    "DGPxUsg8CXEAaniz7Qo5jXJpn5oGGBtWKQGcF2Z9XjKi",
					"symbol":      "USDC",
					"decimals":    6,
				},
			},
			{
				Scheme:  "exact",
				Network: holosol.SolanaMainnetCAIP2,
				Amount:  "100",
				Asset:   holosol.USDCSolanaMint,
				PayTo:   "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
				Extra: map[string]any{
					"facilitator": "https://facilitator.payai.network",
					"feePayer":    "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww",
					"symbol":      "USDC",
					"decimals":    6,
				},
			},
		},
	}
}

func TestX402AutoPayAndSessionReuse(t *testing.T) {
	pr := samplePaymentRequired()
	prHeader, err := holosol.EncodeBase64JSON(pr)
	if err != nil {
		t.Fatal(err)
	}
	payRespHeader, err := holosol.EncodeBase64JSON(holosol.PaymentResponse{
		Success:        true,
		Transaction:    "5txSigSettled",
		Network:        holosol.SolanaMainnetCAIP2,
		Payer:          "BuyerPubkey111",
		SessionToken:   "hs_auto_session_1",
		CreditsCharged: 2,
	})
	if err != nil {
		t.Fatal(err)
	}

	var calls atomic.Int32
	var seenPaths []string
	var mu sync.Mutex

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		seenPaths = append(seenPaths, r.URL.Path)
		mu.Unlock()
		n := calls.Add(1)

		// Verify JSON-RPC payload survived replay identically.
		if !strings.Contains(string(body), `"getSlot"`) {
			t.Errorf("call %d lost request body: %s", n, string(body))
		}

		// Call 1: unpaid -> 402
		if r.URL.Path == "/rpc" && r.Header.Get(holosol.HeaderPaymentSignature) == "" {
			w.Header().Set(holosol.HeaderPaymentRequired, prHeader)
			w.Header().Set(holosol.HeaderCreditsRequired, "2")
			w.Header().Set(holosol.HeaderPriceUSDPerCredit, "0.000050000")
			w.WriteHeader(http.StatusPaymentRequired)
			_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"error":{"code":-32042,"message":"Payment Required"}}`))
			return
		}

		// Call 2: paid via PAYMENT-SIGNATURE -> 200 + PAYMENT-RESPONSE(sessionToken)
		if sig := r.Header.Get(holosol.HeaderPaymentSignature); sig != "" {
			var pp holosol.PaymentPayload
			if err := holosol.DecodeBase64JSON(sig, &pp); err != nil {
				t.Errorf("invalid PAYMENT-SIGNATURE: %v", err)
				w.WriteHeader(http.StatusPaymentRequired)
				return
			}
			if pp.X402Version != 2 || pp.Accepted.Network != holosol.SolanaMainnetCAIP2 {
				t.Errorf("unexpected PaymentPayload: %+v", pp)
			}
			w.Header().Set(holosol.HeaderPaymentResponse, payRespHeader)
			w.Header().Set(holosol.HeaderCreditsCharged, "2")
			w.Header().Set(holosol.HeaderCreditsRemaining, "18")
			w.Header().Set(holosol.HeaderAutoChunks, "1")
			w.Header().Set(holosol.HeaderPlane, "edge")
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":345678901}`))
			return
		}

		// Call 3: subsequent call reuses /s/hs_auto_session_1 with zero 402!
		if r.URL.Path == "/s/hs_auto_session_1" {
			w.Header().Set(holosol.HeaderCreditsCharged, "2")
			w.Header().Set(holosol.HeaderCreditsRemaining, "16")
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":2,"result":345678902}`))
			return
		}

		w.WriteHeader(http.StatusBadRequest)
	}))
	defer srv.Close()

	var signCount atomic.Int32
	var tokenHookVal string
	var telemetries []holosol.Telemetry

	hc := holosol.NewHTTPClient(
		holosol.WithBaseTransport(srv.Client().Transport),
		holosol.WithSessionTokenHook(func(tok string) { tokenHookVal = tok }),
		holosol.WithTelemetryHook(func(tel holosol.Telemetry) { telemetries = append(telemetries, tel) }),
		holosol.WithPayHandler(func(ctx context.Context, req *holosol.PaymentRequired, sel holosol.SelectedRail) (*holosol.PaymentPayload, error) {
			signCount.Add(1)
			if sel.FacilitatorID != holosol.FacilitatorPayAI || !sel.ZeroSolGas {
				t.Errorf("expected PayAI zero-SOL-gas rail, got %+v", sel)
			}
			return &holosol.PaymentPayload{
				X402Version: holosol.X402Version,
				Resource:    req.Resource,
				Accepted:    sel.Accepted,
				Payload:     map[string]any{"transaction": "AQIDmockSignedTx"},
			}, nil
		}),
	)

	// Call 1 (triggers 402 -> sign -> 200)
	rpcClient := &holosol.RPCClient{Endpoint: srv.URL + "/rpc", HTTPClient: hc}
	var slot1 uint64
	if err := rpcClient.Call(context.Background(), "getSlot", nil, &slot1); err != nil {
		t.Fatalf("first Call failed: %v", err)
	}
	if slot1 != 345678901 {
		t.Fatalf("got slot %d, want 345678901", slot1)
	}

	// Call 2 (reuses cached /s/hs_auto_session_1, no second sign!)
	var slot2 uint64
	if err := rpcClient.Call(context.Background(), "getSlot", nil, &slot2); err != nil {
		t.Fatalf("second Call failed: %v", err)
	}
	if slot2 != 345678902 {
		t.Fatalf("got slot %d, want 345678902", slot2)
	}

	if signCount.Load() != 1 {
		t.Fatalf("expected PayHandler called once, got %d", signCount.Load())
	}
	if tokenHookVal != "hs_auto_session_1" {
		t.Fatalf("expected session hook hs_auto_session_1, got %q", tokenHookVal)
	}
	if calls.Load() != 3 {
		t.Fatalf("expected 3 HTTP calls (402, paid 200, cached session 200), got %d", calls.Load())
	}
	if len(telemetries) != 3 || telemetries[2].CreditsRemaining != 16 {
		t.Fatalf("unexpected telemetry history: %+v", telemetries)
	}
	if seenPaths[2] != "/s/hs_auto_session_1" {
		t.Fatalf("expected third call path /s/hs_auto_session_1, got %q", seenPaths[2])
	}
}

func TestExhaustedSessionRecoveryViaRefresherAndX402Fallback(t *testing.T) {
	pr := samplePaymentRequired()
	prHeader, _ := holosol.EncodeBase64JSON(pr)

	// Case A: SessionRefresher tops up exhausted /s/hs_old -> /s/hs_fresh on EVM chain
	t.Run("SessionRefresher", func(t *testing.T) {
		var paths []string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			paths = append(paths, r.URL.Path)
			if r.URL.Path == "/s/hs_old/evm/base" {
				w.Header().Set(holosol.HeaderPaymentRequired, prHeader)
				w.WriteHeader(http.StatusPaymentRequired)
				return
			}
			if r.URL.Path == "/s/hs_fresh/evm/base" {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":"0x1234"}`))
				return
			}
			w.WriteHeader(http.StatusBadRequest)
		}))
		defer srv.Close()

		var sawExpired string
		hc := holosol.NewHTTPClient(
			holosol.WithBaseTransport(srv.Client().Transport),
			holosol.WithSessionToken("hs_old"),
			holosol.WithSessionRefresher(func(ctx context.Context, req *holosol.PaymentRequired, expiredToken string) (string, error) {
				sawExpired = expiredToken
				return "hs_fresh", nil
			}),
		)
		rc := &holosol.RPCClient{Endpoint: srv.URL + "/evm/base", HTTPClient: hc}
		var blockNum string
		if err := rc.Call(context.Background(), "eth_blockNumber", nil, &blockNum); err != nil {
			t.Fatalf("Call failed: %v", err)
		}
		if blockNum != "0x1234" || sawExpired != "hs_old" {
			t.Fatalf("got blockNum=%q sawExpired=%q", blockNum, sawExpired)
		}
		if len(paths) != 2 || paths[0] != "/s/hs_old/evm/base" || paths[1] != "/s/hs_fresh/evm/base" {
			t.Fatalf("unexpected paths: %v", paths)
		}
	})

	// Case B: Exhausted explicit /s/hs_stale/evm/arbitrum falls back to x402 PAYMENT-SIGNATURE on /evm/arbitrum
	t.Run("FallbackToX402StripsStaleSessionPath", func(t *testing.T) {
		var paths []string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			paths = append(paths, r.URL.Path)
			if r.URL.Path == "/s/hs_stale/evm/arbitrum" {
				w.Header().Set(holosol.HeaderPaymentRequired, prHeader)
				w.WriteHeader(http.StatusPaymentRequired)
				return
			}
			if r.URL.Path == "/evm/arbitrum" && r.Header.Get(holosol.HeaderPaymentSignature) != "" {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":"0xa4b1"}`))
				return
			}
			w.WriteHeader(http.StatusBadRequest)
		}))
		defer srv.Close()

		hc := holosol.NewHTTPClient(
			holosol.WithBaseTransport(srv.Client().Transport),
			holosol.WithPayHandler(func(ctx context.Context, req *holosol.PaymentRequired, sel holosol.SelectedRail) (*holosol.PaymentPayload, error) {
				return &holosol.PaymentPayload{
					Accepted: sel.Accepted,
					Payload:  map[string]any{"transaction": "signed"},
				}, nil
			}),
		)
		rc := &holosol.RPCClient{Endpoint: srv.URL + "/s/hs_stale/evm/arbitrum", HTTPClient: hc}
		var cid string
		if err := rc.Call(context.Background(), "eth_chainId", nil, &cid); err != nil {
			t.Fatalf("Call failed: %v", err)
		}
		if cid != "0xa4b1" {
			t.Fatalf("got %q, want 0xa4b1", cid)
		}
		if len(paths) != 2 || paths[0] != "/s/hs_stale/evm/arbitrum" || paths[1] != "/evm/arbitrum" {
			t.Fatalf("unexpected paths: %v", paths)
		}
	})
}

func TestSessionAuthModesAndRequestImmutability(t *testing.T) {
	var gotPath, gotAuth, gotSession string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		gotSession = r.Header.Get(holosol.HeaderHolosolSession)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	// Header mode preserves /evm/polygon and attaches Bearer + X-Holosol-Session
	tr := holosol.NewTransport(
		holosol.WithBaseTransport(srv.Client().Transport),
		holosol.WithSessionToken("hs_hdr_1"),
		holosol.WithSessionAuthMode(holosol.SessionAuthHeader),
	)
	origReq, _ := http.NewRequest(http.MethodPost, srv.URL+"/evm/polygon", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}`))
	resp, err := tr.RoundTrip(origReq)
	if err != nil {
		t.Fatalf("RoundTrip failed: %v", err)
	}
	_ = resp.Body.Close()
	if gotPath != "/evm/polygon" || gotAuth != "Bearer hs_hdr_1" || gotSession != "hs_hdr_1" {
		t.Fatalf("unexpected header auth: path=%q auth=%q sess=%q", gotPath, gotAuth, gotSession)
	}
	// Verify caller's *http.Request was NOT mutated.
	if origReq.URL.Path != "/evm/polygon" || origReq.Header.Get("Authorization") != "" || origReq.Header.Get(holosol.HeaderHolosolSession) != "" {
		t.Fatalf("caller request was mutated: path=%q headers=%v", origReq.URL.Path, origReq.Header)
	}
}

func TestOversizedBodyStreamsWithoutLoss(t *testing.T) {
	payload := bytes.Repeat([]byte("A"), 2048)
	var received []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		received, _ = io.ReadAll(r.Body)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	tr := holosol.NewTransport(
		holosol.WithBaseTransport(srv.Client().Transport),
		holosol.WithMaxBufferedBodyBytes(512),
		holosol.WithPayHandler(func(ctx context.Context, req *holosol.PaymentRequired, sel holosol.SelectedRail) (*holosol.PaymentPayload, error) {
			return &holosol.PaymentPayload{Accepted: sel.Accepted, Payload: map[string]any{}}, nil
		}),
	)
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/rpc", bytes.NewReader(payload))
	resp, err := tr.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip failed: %v", err)
	}
	_ = resp.Body.Close()
	if !bytes.Equal(received, payload) {
		t.Fatalf("oversized body corrupted: got %d bytes, want %d bytes", len(received), len(payload))
	}
}

func TestSelectRailAndDecodeFallbacks(t *testing.T) {
	pr := samplePaymentRequired()

	// Prefer Kobaru
	sel, err := holosol.SelectRail(&pr, holosol.RailSelector{
		PreferredFacilitators: []string{holosol.FacilitatorKobaru},
		RequireZeroSolGas:     true,
	})
	if err != nil || sel.FacilitatorID != holosol.FacilitatorKobaru {
		t.Fatalf("expected kobaru, got %+v err=%v", sel, err)
	}

	// Prefer Base network
	selBase, err := holosol.SelectRail(&pr, holosol.RailSelector{
		PreferredNetworks: []string{"eip155:8453"},
	})
	if err != nil || selBase.Accepted.Network != "eip155:8453" {
		t.Fatalf("expected Base rail, got %+v err=%v", selBase, err)
	}

	// Spend cap enforcement
	if _, err := holosol.SelectRail(&pr, holosol.RailSelector{MaxAmountAtomic: 50}); !errors.Is(err, holosol.ErrAmountExceedsMax) {
		t.Fatalf("expected ErrAmountExceedsMax, got %v", err)
	}

	// Unpadded base64url header decode
	raw, _ := json.Marshal(pr)
	b64url := base64.RawURLEncoding.EncodeToString(raw)
	hdr := http.Header{}
	hdr.Set(holosol.HeaderPaymentRequired, b64url)
	decoded, err := holosol.DecodePaymentRequired(hdr, nil)
	if err != nil || len(decoded.Accepts) != 3 {
		t.Fatalf("DecodePaymentRequired(base64url) failed: %v", err)
	}

	// JSON body fallback when header absent
	decodedBody, err := holosol.DecodePaymentRequired(http.Header{}, raw)
	if err != nil || len(decodedBody.Accepts) != 3 {
		t.Fatalf("DecodePaymentRequired(body fallback) failed: %v", err)
	}

	// JSON-RPC error.data wrapped PaymentRequired fallback
	rpcWrapped, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"error": map[string]any{
			"code":    -32042,
			"message": "Payment Required",
			"data":    pr,
		},
	})
	decodedWrapped, err := holosol.DecodePaymentRequired(http.Header{}, rpcWrapped)
	if err != nil || len(decodedWrapped.Accepts) != 3 {
		t.Fatalf("DecodePaymentRequired(rpc error.data) failed: %v", err)
	}
}

func TestMaxPaymentRetriesPreventsInfinite402Loop(t *testing.T) {
	pr := samplePaymentRequired()
	prHeader, _ := holosol.EncodeBase64JSON(pr)

	var attempts atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts.Add(1)
		w.Header().Set(holosol.HeaderPaymentRequired, prHeader)
		w.WriteHeader(http.StatusPaymentRequired)
		_, _ = w.Write([]byte(`{"error":"payment rejected"}`))
	}))
	defer srv.Close()

	var signs atomic.Int32
	tr := holosol.NewTransport(
		holosol.WithBaseTransport(srv.Client().Transport),
		holosol.WithMaxPaymentRetries(2),
		holosol.WithPayHandler(func(ctx context.Context, req *holosol.PaymentRequired, sel holosol.SelectedRail) (*holosol.PaymentPayload, error) {
			signs.Add(1)
			return &holosol.PaymentPayload{Accepted: sel.Accepted, Payload: map[string]any{"transaction": "bad"}}, nil
		}),
	)

	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/rpc", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"getSlot"}`))
	resp, err := tr.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip returned unexpected error: %v", err)
	}
	_ = resp.Body.Close()

	if resp.StatusCode != http.StatusPaymentRequired {
		t.Fatalf("expected final status 402, got %d", resp.StatusCode)
	}
	if attempts.Load() != 3 || signs.Load() != 2 {
		t.Fatalf("expected 3 attempts (1 initial + 2 retries) and 2 signs, got attempts=%d signs=%d", attempts.Load(), signs.Load())
	}
}

func TestConcurrentAll14ChainsAndBatchJSONRPC(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set(holosol.HeaderCreditsRemaining, "9999")
		trimmed := bytes.TrimSpace(body)
		if len(trimmed) > 0 && trimmed[0] == '[' {
			// Batch response
			_, _ = w.Write([]byte(`[{"jsonrpc":"2.0","id":1,"result":"ok"},{"jsonrpc":"2.0","id":2,"result":"0x1"}]`))
			return
		}
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":"` + r.URL.Path + `"}`))
	}))
	defer srv.Close()

	hc := holosol.NewHTTPClient(
		holosol.WithBaseTransport(srv.Client().Transport),
		holosol.WithSessionToken("hs_concurrent_14"),
	)

	var wg sync.WaitGroup
	chains := holosol.AllChains()
	errs := make(chan error, len(chains)+1)

	for _, c := range chains {
		c := c
		wg.Add(1)
		go func() {
			defer wg.Done()
			endpoint, err := holosol.ChainURL(c.Slug, srv.URL)
			if err != nil {
				errs <- err
				return
			}
			rc := &holosol.RPCClient{Endpoint: endpoint, HTTPClient: hc}
			var gotPath string
			if err := rc.Call(context.Background(), c.FreeProbeMethod, nil, &gotPath); err != nil {
				errs <- err
				return
			}
			wantPath := "/s/hs_concurrent_14"
			if c.Family == holosol.ChainFamilyEVM {
				wantPath += "/evm/" + c.Slug
			}
			if gotPath != wantPath {
				errs <- errors.New("path mismatch for " + c.Slug + ": got " + gotPath + " want " + wantPath)
			}
		}()
	}

	// Parallel batch JSON-RPC call
	wg.Add(1)
	go func() {
		defer wg.Done()
		rc := &holosol.RPCClient{Endpoint: srv.URL + "/rpc", HTTPClient: hc}
		res, err := rc.BatchCall(context.Background(), []holosol.RPCRequest{
			{Method: "getHealth"},
			{Method: "getSlot"},
		})
		if err != nil {
			errs <- err
			return
		}
		if len(res) != 2 {
			errs <- errors.New("expected 2 batch items")
		}
	}()

	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
}
