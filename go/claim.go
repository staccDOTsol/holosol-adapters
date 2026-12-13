package holosol

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// ClaimPath is the Zero-SDK plain-URL session minter endpoint path.
const ClaimPath = "/x402/claim"

// ClaimRequest is the JSON request body for POST /x402/claim.
type ClaimRequest struct {
	// Chain is any of the 14 supported chain slugs or aliases (defaults to "solana").
	Chain string `json:"chain,omitempty"`
	// TxSig is a confirmed Solana transaction signature (when Chain is "solana").
	TxSig string `json:"txSig,omitempty"`
	// TxHash is a confirmed 0x-prefixed EVM transaction hash (when Chain is an EVM chain).
	TxHash string `json:"txHash,omitempty"`
	// TopUpToken optionally adds the newly claimed credits to an existing hs_... session token.
	TopUpToken string `json:"topUpToken,omitempty"`
}

// ClaimResponse is the JSON response from POST /x402/claim on HTTP 200.
type ClaimResponse struct {
	OK               bool              `json:"ok"`
	TxSig            string            `json:"txSig,omitempty"`
	TxHash           string            `json:"txHash,omitempty"`
	Chain            string            `json:"chain"`
	Rail             string            `json:"rail,omitempty"`
	AssetSymbol      string            `json:"assetSymbol,omitempty"`
	Payer            string            `json:"payer,omitempty"`
	USDCredited      float64           `json:"usdCredited,omitempty"`
	LiveUSDPerCredit float64           `json:"liveUsdPerCredit,omitempty"`
	CreditsMinted    int64             `json:"creditsMinted,omitempty"`
	CreditsRemaining int64             `json:"creditsRemaining,omitempty"`
	Token            string            `json:"token"`
	RPCURL           string            `json:"rpcUrl"`
	EVMURLs          map[string]string `json:"evmUrls,omitempty"`
	TopUpEndpoint    string            `json:"topUpEndpoint,omitempty"`
	Note             string            `json:"note,omitempty"`
}

// URLForChain returns the Zero-SDK plain session URL for any of the 14 chains
// from this ClaimResponse (falling back to SessionURL if not present in EVMURLs).
func (r *ClaimResponse) URLForChain(chain string, baseURL ...string) (string, error) {
	if r == nil {
		return "", fmt.Errorf("holosol: nil claim response")
	}
	spec, ok := LookupChain(chain)
	if !ok {
		return "", fmt.Errorf("holosol: unknown chain %q", chain)
	}
	if spec.Family == ChainFamilySolana && strings.TrimSpace(r.RPCURL) != "" {
		return r.RPCURL, nil
	}
	if spec.Family == ChainFamilyEVM && r.EVMURLs != nil {
		if u := strings.TrimSpace(r.EVMURLs[spec.Slug]); u != "" {
			return u, nil
		}
	}
	return SessionURL(r.Token, spec.Slug, baseURL...)
}

// ClaimError represents an error returned by POST /x402/claim.
type ClaimError struct {
	Status          int    `json:"status"`
	Message         string `json:"error"`
	Code            string `json:"code,omitempty"`
	TreasurySol     string `json:"treasurySol,omitempty"`
	TreasuryUSDCATA string `json:"treasuryUsdcAta,omitempty"`
	TreasuryUSDTATA string `json:"treasuryUsdtAta,omitempty"`
	TreasuryUSDGATA string `json:"treasuryUsdgAta,omitempty"`
	TreasuryEVM     string `json:"treasuryEvm,omitempty"`
}

func (e *ClaimError) Error() string {
	if e == nil {
		return "<nil>"
	}
	if e.Code != "" {
		return fmt.Sprintf("holosol: claim failed (HTTP %d, %s): %s", e.Status, e.Code, RedactSessionURL(e.Message))
	}
	return fmt.Sprintf("holosol: claim failed (HTTP %d): %s", e.Status, RedactSessionURL(e.Message))
}

// ClaimInfo describes the live deposit treasuries and rates returned by GET /x402/claim.
type ClaimInfo struct {
	Endpoint             string         `json:"endpoint"`
	Description          string         `json:"description"`
	LiveUSDPerCredit     float64        `json:"liveUsdPerCredit"`
	CreditsPerUSD        int64          `json:"creditsPerUsd"`
	FreeTrialReadsPer10m int            `json:"freeTrialReadsPer10m"`
	SolanaAssets         map[string]any `json:"solanaAssets,omitempty"`
	EVMAssets            map[string]any `json:"evmAssets,omitempty"`
	ZeroSDKPlainURL      map[string]any `json:"zeroSdkPlainUrl,omitempty"`
	RequestSchema        map[string]any `json:"requestSchema,omitempty"`
}

// ClaimClient interacts with GET/POST /x402/claim to mint or top up Zero-SDK /s/<token> URLs.
type ClaimClient struct {
	BaseURL    string
	HTTPClient *http.Client
}

// NewClaimClient constructs a ClaimClient targeting baseURL (defaults to https://holosol.xyz).
func NewClaimClient(baseURL ...string) *ClaimClient {
	return &ClaimClient{
		BaseURL:    normalizeOrigin(baseURL...),
		HTTPClient: http.DefaultClient,
	}
}

func (c *ClaimClient) httpClient() *http.Client {
	if c != nil && c.HTTPClient != nil {
		return c.HTTPClient
	}
	return http.DefaultClient
}

func (c *ClaimClient) endpoint() string {
	base := DefaultBaseURL
	if c != nil && strings.TrimSpace(c.BaseURL) != "" {
		base = normalizeOrigin(c.BaseURL)
	}
	return base + ClaimPath
}

// Info queries GET /x402/claim for deposit treasuries, accepted assets, and live rates.
func (c *ClaimClient) Info(ctx context.Context) (*ClaimInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.endpoint(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("holosol: read /x402/claim info: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, &ClaimError{
			Status:  resp.StatusCode,
			Message: strings.TrimSpace(string(raw)),
		}
	}
	var info ClaimInfo
	if err := json.Unmarshal(raw, &info); err != nil {
		return nil, fmt.Errorf("holosol: decode /x402/claim info: %w", err)
	}
	return &info, nil
}

// Claim verifies a confirmed deposit on any of the 14 chains via POST /x402/claim
// and returns a universal /s/<token> session working across Solana + all 13 EVM chains.
func (c *ClaimClient) Claim(ctx context.Context, in ClaimRequest) (*ClaimResponse, error) {
	chainRaw := strings.TrimSpace(in.Chain)
	if chainRaw == "" {
		chainRaw = "solana"
	}
	spec, ok := LookupChain(chainRaw)
	if !ok {
		return nil, fmt.Errorf("holosol: unknown claim chain %q", in.Chain)
	}
	in.Chain = spec.Slug

	if spec.Family == ChainFamilySolana && strings.TrimSpace(in.TxSig) == "" && strings.TrimSpace(in.TxHash) == "" {
		return nil, fmt.Errorf("holosol: txSig is required for solana claim")
	}
	if spec.Family == ChainFamilyEVM && strings.TrimSpace(in.TxHash) == "" && strings.TrimSpace(in.TxSig) == "" {
		return nil, fmt.Errorf("holosol: txHash is required for %s claim", spec.Slug)
	}

	payload, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint(), bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("holosol: read /x402/claim response: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		ce := &ClaimError{Status: resp.StatusCode}
		if jsonErr := json.Unmarshal(raw, ce); jsonErr != nil || ce.Message == "" {
			ce.Message = strings.TrimSpace(string(raw))
		}
		if ce.Status == 0 {
			ce.Status = resp.StatusCode
		}
		return nil, ce
	}

	var out ClaimResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("holosol: decode /x402/claim response: %w", err)
	}
	if !out.OK || strings.TrimSpace(out.Token) == "" {
		return nil, &ClaimError{
			Status:  resp.StatusCode,
			Message: "claim response missing token",
		}
	}
	return &out, nil
}

// ClaimSession is a convenience wrapper around NewClaimClient().Claim(ctx, in).
func ClaimSession(ctx context.Context, in ClaimRequest, baseURL ...string) (*ClaimResponse, error) {
	return NewClaimClient(baseURL...).Claim(ctx, in)
}
