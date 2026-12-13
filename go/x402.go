package holosol

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

const (
	// X402Version is the x402 protocol version spoken by Holosol SuperRPC.
	X402Version = 2

	// x402 v2 HTTP headers.
	HeaderPaymentRequired  = "PAYMENT-REQUIRED"
	HeaderPaymentSignature = "PAYMENT-SIGNATURE"
	HeaderPaymentResponse  = "PAYMENT-RESPONSE"
	HeaderHolosolSession   = "X-Holosol-Session"

	// Holosol pricing, credits, trial, cache, and chunking telemetry headers.
	HeaderPriceUSDPerCredit = "X-Holosol-Price-Usd-Per-Credit"
	HeaderFeeUSD            = "X-Holosol-Fee-Usd"
	HeaderUsageMult         = "X-Holosol-Usage-Mult"
	HeaderCallerMult        = "X-Holosol-Caller-Mult"
	HeaderCreditsRequired   = "X-Holosol-Credits-Required"
	HeaderCreditsCharged    = "X-Holosol-Credits-Charged"
	HeaderCreditsRemaining  = "X-Holosol-Credits-Remaining"
	HeaderTrialRemaining    = "X-Holosol-Trial-Remaining"
	HeaderTrialLimit        = "X-Holosol-Trial-Limit"
	HeaderCache             = "X-Holosol-Cache"
	HeaderPlane             = "X-Holosol-Plane"
	HeaderAutoChunks        = "X-Holosol-Auto-Chunks"
	HeaderDiscovery         = "X-Holosol-Discovery"

	// Known zero-key mainnet x402 facilitators advertised by Holosol.
	FacilitatorPayAI        = "payai"
	FacilitatorKobaru       = "kobaru"
	FacilitatorUltravioleta = "ultravioleta"
	FacilitatorDexter       = "dexter"
	FacilitatorMogami       = "mogami"
	FacilitatorNative       = "holosol-native"
)

var (
	// ErrNoMatchingRail indicates none of the 402 accepts[] matched RailSelector constraints.
	ErrNoMatchingRail = errors.New("holosol: no matching x402 payment rail in accepts[]")
	// ErrAmountExceedsMax indicates the selected rail amount exceeded MaxAmountAtomic.
	ErrAmountExceedsMax = errors.New("holosol: x402 payment amount exceeds configured maximum")
	// ErrMissingPaymentRequired indicates an HTTP 402 response had neither a valid PAYMENT-REQUIRED header nor JSON accepts[].
	ErrMissingPaymentRequired = errors.New("holosol: HTTP 402 response missing PAYMENT-REQUIRED envelope")
)

// PaymentRequirements is a single entry inside x402 v2 PaymentRequired.Accepts.
type PaymentRequirements struct {
	Scheme            string         `json:"scheme"`
	Network           string         `json:"network"`
	Amount            string         `json:"amount"`
	Asset             string         `json:"asset"`
	PayTo             string         `json:"payTo"`
	MaxTimeoutSeconds int            `json:"maxTimeoutSeconds,omitempty"`
	Extra             map[string]any `json:"extra,omitempty"`
}

// PaymentRequired is the x402 v2 challenge returned in PAYMENT-REQUIRED (or 402 JSON body).
type PaymentRequired struct {
	X402Version int                   `json:"x402Version"`
	Error       string                `json:"error,omitempty"`
	Resource    map[string]any        `json:"resource,omitempty"`
	Accepts     []PaymentRequirements `json:"accepts"`
	Extensions  map[string]any        `json:"extensions,omitempty"`
}

// PaymentPayload is the x402 v2 proof encoded as base64 JSON in PAYMENT-SIGNATURE.
type PaymentPayload struct {
	X402Version int                 `json:"x402Version"`
	Resource    map[string]any      `json:"resource,omitempty"`
	Accepted    PaymentRequirements `json:"accepted"`
	Payload     map[string]any      `json:"payload"`
	Extensions  map[string]any      `json:"extensions,omitempty"`
}

// PaymentResponse is the settlement receipt decoded from PAYMENT-RESPONSE on HTTP 200.
type PaymentResponse struct {
	Success        bool   `json:"success"`
	Transaction    string `json:"transaction,omitempty"`
	Network        string `json:"network,omitempty"`
	Payer          string `json:"payer,omitempty"`
	SessionToken   string `json:"sessionToken,omitempty"`
	CreditsCharged int64  `json:"creditsCharged,omitempty"`
	ErrorReason    string `json:"errorReason,omitempty"`
}

// SelectedRail is the resolved payment option chosen from PaymentRequired.Accepts.
type SelectedRail struct {
	Accepted       PaymentRequirements
	FacilitatorID  string
	FacilitatorURL string
	FeePayer       string
	Symbol         string
	Decimals       int
	AmountAtomic   uint64
	ZeroSolGas     bool
}

// RailSelector controls how Transport picks a rail from PaymentRequired.Accepts.
type RailSelector struct {
	// PreferredNetworks restricts or prioritizes CAIP-2 networks (e.g. SolanaMainnetCAIP2, "eip155:8453").
	PreferredNetworks []string
	// PreferredFacilitators ranks facilitator IDs (default: payai, kobaru, ultravioleta, dexter, mogami, holosol-native).
	PreferredFacilitators []string
	// PreferredSchemes filters or prioritizes schemes (e.g. "exact", "batch-settlement").
	PreferredSchemes []string
	// RequireZeroSolGas filters to facilitator rails that sponsor Solana transaction fees.
	RequireZeroSolGas bool
	// MaxAmountAtomic caps the atomic payment amount (0 means unlimited).
	MaxAmountAtomic uint64
}

// Telemetry captures Holosol pricing, metering, trial, cache, and chunking response headers.
type Telemetry struct {
	StatusCode        int
	PriceUSDPerCredit float64
	FeeUSD            float64
	UsageMult         float64
	CallerMult        float64
	CreditsRequired   int64
	CreditsCharged    int64
	CreditsRemaining  int64
	HasCreditsRemain  bool
	TrialRemaining    int64
	HasTrialRemaining bool
	TrialLimit        int64
	Cache             string
	Plane             string
	AutoChunks        int
	DiscoveryURL      string
	PaymentResponse   *PaymentResponse
}

var defaultFacilitatorOrder = []string{
	FacilitatorPayAI,
	FacilitatorKobaru,
	FacilitatorUltravioleta,
	FacilitatorDexter,
	FacilitatorMogami,
	FacilitatorNative,
}

// EncodeBase64JSON marshals v as standard base64-encoded JSON for x402 headers.
func EncodeBase64JSON(v any) (string, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return "", fmt.Errorf("holosol: marshal x402 payload: %w", err)
	}
	return base64.StdEncoding.EncodeToString(raw), nil
}

// DecodeBase64JSON decodes standard or URL-safe base64 (padded or unpadded) JSON into dst.
func DecodeBase64JSON(b64 string, dst any) error {
	clean := strings.TrimSpace(b64)
	if clean == "" {
		return errors.New("holosol: empty base64 value")
	}
	clean = strings.NewReplacer("-", "+", "_", "/").Replace(clean)
	if rem := len(clean) % 4; rem != 0 {
		clean += strings.Repeat("=", 4-rem)
	}
	raw, err := base64.StdEncoding.DecodeString(clean)
	if err != nil {
		return fmt.Errorf("holosol: decode base64: %w", err)
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return fmt.Errorf("holosol: decode JSON: %w", err)
	}
	return nil
}

// DecodePaymentRequired extracts a PaymentRequired envelope from an HTTP 402 response's
// PAYMENT-REQUIRED header, falling back to the response body JSON if needed.
func DecodePaymentRequired(h http.Header, body []byte) (*PaymentRequired, error) {
	if h != nil {
		if rawHdr := strings.TrimSpace(h.Get(HeaderPaymentRequired)); rawHdr != "" {
			var pr PaymentRequired
			if err := DecodeBase64JSON(rawHdr, &pr); err == nil && len(pr.Accepts) > 0 {
				if pr.X402Version == 0 {
					pr.X402Version = X402Version
				}
				return &pr, nil
			}
		}
	}

	if len(body) > 0 {
		var pr PaymentRequired
		if err := json.Unmarshal(body, &pr); err == nil && len(pr.Accepts) > 0 {
			if pr.X402Version == 0 {
				pr.X402Version = X402Version
			}
			return &pr, nil
		}
		// Some gateways wrap PaymentRequired inside JSON-RPC error.data
		var rpcWrap struct {
			Error *struct {
				Data *PaymentRequired `json:"data"`
			} `json:"error"`
		}
		if err := json.Unmarshal(body, &rpcWrap); err == nil &&
			rpcWrap.Error != nil && rpcWrap.Error.Data != nil && len(rpcWrap.Error.Data.Accepts) > 0 {
			pr := rpcWrap.Error.Data
			if pr.X402Version == 0 {
				pr.X402Version = X402Version
			}
			return pr, nil
		}
	}

	return nil, ErrMissingPaymentRequired
}

// DecodePaymentResponse decodes the PAYMENT-RESPONSE header if present.
func DecodePaymentResponse(h http.Header) (*PaymentResponse, error) {
	if h == nil {
		return nil, nil
	}
	raw := strings.TrimSpace(h.Get(HeaderPaymentResponse))
	if raw == "" {
		return nil, nil
	}
	var pr PaymentResponse
	if err := DecodeBase64JSON(raw, &pr); err != nil {
		return nil, err
	}
	return &pr, nil
}

// ParseTelemetry parses X-Holosol-* and PAYMENT-RESPONSE headers from an HTTP response.
func ParseTelemetry(resp *http.Response) Telemetry {
	if resp == nil {
		return Telemetry{}
	}
	h := resp.Header
	t := Telemetry{
		StatusCode:   resp.StatusCode,
		Cache:        strings.TrimSpace(h.Get(HeaderCache)),
		Plane:        strings.TrimSpace(h.Get(HeaderPlane)),
		DiscoveryURL: strings.TrimSpace(h.Get(HeaderDiscovery)),
	}
	t.PriceUSDPerCredit, _ = strconv.ParseFloat(strings.TrimSpace(h.Get(HeaderPriceUSDPerCredit)), 64)
	t.FeeUSD, _ = strconv.ParseFloat(strings.TrimSpace(h.Get(HeaderFeeUSD)), 64)
	t.UsageMult, _ = strconv.ParseFloat(strings.TrimSpace(h.Get(HeaderUsageMult)), 64)
	t.CallerMult, _ = strconv.ParseFloat(strings.TrimSpace(h.Get(HeaderCallerMult)), 64)
	t.CreditsRequired, _ = strconv.ParseInt(strings.TrimSpace(h.Get(HeaderCreditsRequired)), 10, 64)
	t.CreditsCharged, _ = strconv.ParseInt(strings.TrimSpace(h.Get(HeaderCreditsCharged)), 10, 64)
	if v := strings.TrimSpace(h.Get(HeaderCreditsRemaining)); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			t.CreditsRemaining = n
			t.HasCreditsRemain = true
		}
	}
	if v := strings.TrimSpace(h.Get(HeaderTrialRemaining)); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			t.TrialRemaining = n
			t.HasTrialRemaining = true
		}
	}
	t.TrialLimit, _ = strconv.ParseInt(strings.TrimSpace(h.Get(HeaderTrialLimit)), 10, 64)
	t.AutoChunks, _ = strconv.Atoi(strings.TrimSpace(h.Get(HeaderAutoChunks)))
	if pr, err := DecodePaymentResponse(h); err == nil && pr != nil {
		t.PaymentResponse = pr
	}
	return t
}

func stringFromExtra(extra map[string]any, key string) string {
	if extra == nil {
		return ""
	}
	if s, ok := extra[key].(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

func intFromExtra(extra map[string]any, key string) int {
	if extra == nil {
		return 0
	}
	switch v := extra[key].(type) {
	case float64:
		return int(v)
	case int:
		return v
	case json.Number:
		n, _ := v.Int64()
		return int(n)
	}
	return 0
}

func identifyFacilitator(req PaymentRequirements) (id, rawURL string) {
	rawURL = stringFromExtra(req.Extra, "facilitator")
	low := strings.ToLower(rawURL)
	switch {
	case strings.Contains(low, "payai"):
		return FacilitatorPayAI, rawURL
	case strings.Contains(low, "kobaru"):
		return FacilitatorKobaru, rawURL
	case strings.Contains(low, "ultravioleta"):
		return FacilitatorUltravioleta, rawURL
	case strings.Contains(low, "dexter"):
		return FacilitatorDexter, rawURL
	case strings.Contains(low, "mogami"):
		return FacilitatorMogami, rawURL
	case strings.Contains(low, "holosol-native") || rawURL == "":
		return FacilitatorNative, rawURL
	default:
		return low, rawURL
	}
}

func indexIn(list []string, target string) int {
	t := strings.ToLower(strings.TrimSpace(target))
	for i, item := range list {
		if strings.ToLower(strings.TrimSpace(item)) == t {
			return i
		}
	}
	return -1
}

// SelectRail chooses the best PaymentRequirements from pr.Accepts according to sel.
func SelectRail(pr *PaymentRequired, sel RailSelector) (SelectedRail, error) {
	if pr == nil || len(pr.Accepts) == 0 {
		return SelectedRail{}, ErrNoMatchingRail
	}
	facOrder := sel.PreferredFacilitators
	if len(facOrder) == 0 {
		facOrder = defaultFacilitatorOrder
	}

	var best *SelectedRail
	bestScore := -1
	sawOverBudget := false

	for _, acc := range pr.Accepts {
		if len(sel.PreferredNetworks) > 0 && indexIn(sel.PreferredNetworks, acc.Network) < 0 {
			continue
		}
		if len(sel.PreferredSchemes) > 0 && indexIn(sel.PreferredSchemes, acc.Scheme) < 0 {
			continue
		}

		facID, facURL := identifyFacilitator(acc)
		feePayer := stringFromExtra(acc.Extra, "feePayer")
		zeroSolGas := acc.Network == SolanaMainnetCAIP2 && feePayer != "" && facID != FacilitatorNative
		if sel.RequireZeroSolGas && !zeroSolGas {
			continue
		}

		amt, err := strconv.ParseUint(strings.TrimSpace(acc.Amount), 10, 64)
		if err != nil {
			// Large uint256 amounts (e.g. 18-decimal ERC-20) exceed uint64; if MaxAmountAtomic is set, skip.
			if sel.MaxAmountAtomic > 0 {
				sawOverBudget = true
				continue
			}
			amt = 0
		}
		if sel.MaxAmountAtomic > 0 && amt > sel.MaxAmountAtomic {
			sawOverBudget = true
			continue
		}

		score := 0
		if len(sel.PreferredNetworks) > 0 {
			idx := indexIn(sel.PreferredNetworks, acc.Network)
			score += (len(sel.PreferredNetworks) - idx) * 1000
		} else if acc.Network == SolanaMainnetCAIP2 {
			score += 200
		}

		if idx := indexIn(facOrder, facID); idx >= 0 {
			score += (len(facOrder) - idx) * 100
		}
		if zeroSolGas {
			score += 50
		}
		if len(sel.PreferredSchemes) > 0 {
			idx := indexIn(sel.PreferredSchemes, acc.Scheme)
			score += (len(sel.PreferredSchemes) - idx) * 20
		} else if acc.Scheme == "exact" {
			score += 10
		}

		cand := SelectedRail{
			Accepted:       acc,
			FacilitatorID:  facID,
			FacilitatorURL: facURL,
			FeePayer:       feePayer,
			Symbol:         stringFromExtra(acc.Extra, "symbol"),
			Decimals:       intFromExtra(acc.Extra, "decimals"),
			AmountAtomic:   amt,
			ZeroSolGas:     zeroSolGas,
		}
		if best == nil || score > bestScore {
			c := cand
			best = &c
			bestScore = score
		}
	}

	if best == nil {
		if sawOverBudget {
			return SelectedRail{}, ErrAmountExceedsMax
		}
		return SelectedRail{}, ErrNoMatchingRail
	}
	return *best, nil
}

var sessionURLSecretRe = regexp.MustCompile(`/s/[^/\s?#]+`)

// RedactSessionURL replaces any /s/<token> segment with /s/[REDACTED] for safe logging.
func RedactSessionURL(s string) string {
	return sessionURLSecretRe.ReplaceAllString(s, "/s/[REDACTED]")
}
