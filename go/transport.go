package holosol

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// SessionAuthMode controls how Transport attaches a cached or configured session token.
type SessionAuthMode int

const (
	// SessionAuthPath rewrites /rpc -> /s/<token> and /evm/<chain> -> /s/<token>/evm/<chain>
	// (matching Holosol Zero-SDK plain session URLs). Non-RPC paths fall back to headers.
	SessionAuthPath SessionAuthMode = iota
	// SessionAuthHeader sends Authorization: Bearer <token> and X-Holosol-Session: <token>
	// without rewriting the request path.
	SessionAuthHeader
	// SessionAuthBoth rewrites RPC paths to /s/<token> AND sends X-Holosol-Session.
	SessionAuthBoth
)

const (
	defaultMaxPaymentRetries    = 1
	defaultMaxBufferedBodyBytes = 16 << 20 // 16 MiB (handles 500-item batches & 10k gMA)
	max402BodyReadBytes         = 256 << 10
)

// PayHandler signs an x402 v2 payment for the chosen rail and returns a PaymentPayload.
type PayHandler func(ctx context.Context, req *PaymentRequired, selected SelectedRail) (*PaymentPayload, error)

// SessionRefresher mints or tops up a /s/<token> session (e.g. via ClaimSession)
// when an existing session is exhausted or missing and HTTP 402 is received.
type SessionRefresher func(ctx context.Context, req *PaymentRequired, expiredToken string) (newToken string, err error)

// Option configures a Transport or http.Client created via NewTransport / NewHTTPClient.
type Option func(*transportConfig)

type transportConfig struct {
	base                 http.RoundTripper
	sessionToken         string
	sessionAuthMode      SessionAuthMode
	payHandler           PayHandler
	sessionRefresher     SessionRefresher
	railSelector         RailSelector
	maxPaymentRetries    int
	maxBufferedBodyBytes int64
	onTelemetry          func(Telemetry)
	onSessionToken       func(string)
	userAgent            string
	clientTimeout        time.Duration
}

// WithBaseTransport sets the underlying http.RoundTripper (defaults to http.DefaultTransport).
func WithBaseTransport(rt http.RoundTripper) Option {
	return func(c *transportConfig) {
		if rt != nil {
			c.base = rt
		}
	}
}

// WithSessionToken configures an initial Holosol /s/<token> session token (e.g. from POST /x402/claim).
func WithSessionToken(token string) Option {
	return func(c *transportConfig) {
		c.sessionToken = strings.TrimSpace(token)
	}
}

// WithSessionAuthMode selects whether session tokens are sent via /s/<token> URL path rewriting,
// HTTP headers, or both (defaults to SessionAuthPath).
func WithSessionAuthMode(mode SessionAuthMode) Option {
	return func(c *transportConfig) {
		c.sessionAuthMode = mode
	}
}

// WithPayHandler enables automatic x402 v2 payment signing on HTTP 402 responses.
func WithPayHandler(fn PayHandler) Option {
	return func(c *transportConfig) {
		c.payHandler = fn
	}
}

// WithSessionRefresher enables automatic Zero-SDK session refresh/top-up on HTTP 402 responses.
func WithSessionRefresher(fn SessionRefresher) Option {
	return func(c *transportConfig) {
		c.sessionRefresher = fn
	}
}

// WithRailSelector configures facilitator, network, scheme, and spend-cap preferences for x402 v2.
func WithRailSelector(sel RailSelector) Option {
	return func(c *transportConfig) {
		c.railSelector = sel
	}
}

// WithMaxPaymentRetries limits how many times RoundTrip retries a request after HTTP 402 (default 1).
func WithMaxPaymentRetries(n int) Option {
	return func(c *transportConfig) {
		if n >= 0 {
			c.maxPaymentRetries = n
		}
	}
}

// WithMaxBufferedBodyBytes caps the request body size buffered for 402 replay (default 16 MiB).
func WithMaxBufferedBodyBytes(n int64) Option {
	return func(c *transportConfig) {
		if n > 0 {
			c.maxBufferedBodyBytes = n
		}
	}
}

// WithTelemetryHook registers a callback invoked with parsed X-Holosol-* headers on every response.
func WithTelemetryHook(fn func(Telemetry)) Option {
	return func(c *transportConfig) {
		c.onTelemetry = fn
	}
}

// WithSessionTokenHook registers a callback invoked whenever a new session token is acquired.
func WithSessionTokenHook(fn func(string)) Option {
	return func(c *transportConfig) {
		c.onSessionToken = fn
	}
}

// WithUserAgent sets a default User-Agent header if the outgoing request does not specify one.
func WithUserAgent(ua string) Option {
	return func(c *transportConfig) {
		c.userAgent = strings.TrimSpace(ua)
	}
}

// WithTimeout configures http.Client.Timeout when using NewHTTPClient.
func WithTimeout(d time.Duration) Option {
	return func(c *transportConfig) {
		c.clientTimeout = d
	}
}

// Transport implements net/http.RoundTripper for Holosol SuperRPC across all 14 chains.
// It is safe for concurrent use by multiple goroutines (e.g. go-ethereum/ethclient and solana-go/rpc).
type Transport struct {
	base                 http.RoundTripper
	sessionAuthMode      SessionAuthMode
	payHandler           PayHandler
	sessionRefresher     SessionRefresher
	railSelector         RailSelector
	maxPaymentRetries    int
	maxBufferedBodyBytes int64
	onTelemetry          func(Telemetry)
	onSessionToken       func(string)
	userAgent            string

	mu            sync.RWMutex
	sessionToken  string
	lastTelemetry Telemetry
}

// NewTransport constructs a Holosol net/http.RoundTripper that plugs directly into
// go-ethereum/ethclient, solana-go/rpc, and stock net/http clients.
func NewTransport(opts ...Option) *Transport {
	cfg := transportConfig{
		base:                 http.DefaultTransport,
		sessionAuthMode:      SessionAuthPath,
		maxPaymentRetries:    defaultMaxPaymentRetries,
		maxBufferedBodyBytes: defaultMaxBufferedBodyBytes,
	}
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}
	return &Transport{
		base:                 cfg.base,
		sessionAuthMode:      cfg.sessionAuthMode,
		payHandler:           cfg.payHandler,
		sessionRefresher:     cfg.sessionRefresher,
		railSelector:         cfg.railSelector,
		maxPaymentRetries:    cfg.maxPaymentRetries,
		maxBufferedBodyBytes: cfg.maxBufferedBodyBytes,
		onTelemetry:          cfg.onTelemetry,
		onSessionToken:       cfg.onSessionToken,
		userAgent:            cfg.userAgent,
		sessionToken:         cfg.sessionToken,
	}
}

// NewHTTPClient returns an *http.Client backed by NewTransport(opts...).
func NewHTTPClient(opts ...Option) *http.Client {
	cfg := transportConfig{}
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}
	return &http.Client{
		Transport: NewTransport(opts...),
		Timeout:   cfg.clientTimeout,
	}
}

// SessionToken returns the currently cached Holosol session token (if any).
func (t *Transport) SessionToken() string {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.sessionToken
}

// SetSessionToken updates the active Holosol session token in a thread-safe manner.
func (t *Transport) SetSessionToken(token string) {
	tok := strings.TrimSpace(token)
	t.mu.Lock()
	changed := tok != "" && tok != t.sessionToken
	t.sessionToken = tok
	t.mu.Unlock()
	if changed && t.onSessionToken != nil {
		t.onSessionToken(tok)
	}
}

// LastTelemetry returns the most recent parsed Holosol telemetry headers.
func (t *Transport) LastTelemetry() Telemetry {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.lastTelemetry
}

// ClaimAndUse verifies a confirmed deposit on any of the 14 chains via POST /x402/claim,
// caches the resulting universal /s/<token> session on this Transport, and returns the ClaimResponse.
func (t *Transport) ClaimAndUse(ctx context.Context, in ClaimRequest, baseURL ...string) (*ClaimResponse, error) {
	cc := &ClaimClient{
		BaseURL:    normalizeOrigin(baseURL...),
		HTTPClient: &http.Client{Transport: t.base},
	}
	res, err := cc.Claim(ctx, in)
	if err != nil {
		return nil, err
	}
	t.SetSessionToken(res.Token)
	return res, nil
}

// RoundTrip executes a single HTTP transaction, transparently applying /s/<token> or header
// session auth and automatically recovering from HTTP 402 via SessionRefresher or x402 v2 PayHandler.
func (t *Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	if req == nil || req.URL == nil {
		return nil, fmt.Errorf("holosol: nil request or URL")
	}

	canRecover := t.maxPaymentRetries > 0 && (t.payHandler != nil || t.sessionRefresher != nil)
	var bodyBytes []byte
	var overflowBody io.ReadCloser
	bodyBuffered := false

	if req.Body != nil && canRecover {
		var err error
		bodyBytes, bodyBuffered, err = readBoundedBody(req.Body, t.maxBufferedBodyBytes)
		if err != nil {
			_ = req.Body.Close()
			return nil, fmt.Errorf("holosol: buffer request body: %w", err)
		}
		if bodyBuffered {
			_ = req.Body.Close()
		} else {
			overflowBody = struct {
				io.Reader
				io.Closer
			}{
				Reader: io.MultiReader(bytes.NewReader(bodyBytes), req.Body),
				Closer: req.Body,
			}
		}
	}

	// Build initial attempt without mutating caller's *http.Request.
	usedToken := ""
	explicitPathToken := extractPathSessionToken(req.URL.Path)
	attemptReq := t.prepareAttempt(req, bodyBytes, bodyBuffered, "", "", false)
	if overflowBody != nil {
		attemptReq.Body = overflowBody
	}
	if explicitPathToken != "" {
		usedToken = explicitPathToken
	} else if !hasCallerAuth(req) {
		usedToken = t.SessionToken()
		if usedToken != "" {
			t.applySessionAuth(attemptReq, usedToken)
		}
	}

	resp, err := t.base.RoundTrip(attemptReq)
	if err != nil {
		return nil, fmt.Errorf("holosol: %s", RedactSessionURL(err.Error()))
	}
	t.recordResponse(resp)

	if resp.StatusCode != http.StatusPaymentRequired || !canRecover {
		return resp, nil
	}
	if req.Body != nil && !bodyBuffered {
		// Request body exceeded maxBufferedBodyBytes so it cannot be replayed safely.
		return resp, nil
	}

	for attempt := 0; attempt < t.maxPaymentRetries && resp.StatusCode == http.StatusPaymentRequired; attempt++ {
		body402, _ := io.ReadAll(io.LimitReader(resp.Body, max402BodyReadBytes))
		_ = resp.Body.Close()

		pr, decErr := DecodePaymentRequired(resp.Header, body402)
		if decErr != nil {
			// Restore readable 402 response body for caller inspection.
			resp.Body = io.NopCloser(bytes.NewReader(body402))
			return resp, nil
		}

		if err := req.Context().Err(); err != nil {
			return nil, err
		}

		// Strategy 1: If a SessionRefresher is provided and either we had a session token
		// or no x402 PayHandler is configured, refresh/top up the /s/<token> session first.
		if t.sessionRefresher != nil && (usedToken != "" || t.payHandler == nil) {
			newToken, refErr := t.sessionRefresher(req.Context(), pr, usedToken)
			if refErr == nil && strings.TrimSpace(newToken) != "" {
				newToken = strings.TrimSpace(newToken)
				t.SetSessionToken(newToken)
				usedToken = newToken

				retryReq := t.prepareAttempt(req, bodyBytes, true, newToken, "", true)
				resp, err = t.base.RoundTrip(retryReq)
				if err != nil {
					return nil, fmt.Errorf("holosol: %s", RedactSessionURL(err.Error()))
				}
				t.recordResponse(resp)
				continue
			}
			// If refresher failed and there is no x402 PayHandler fallback, return the refresh error.
			if t.payHandler == nil {
				return nil, fmt.Errorf("holosol: session refresh failed: %s", RedactSessionURL(refErr.Error()))
			}
		}

		// Strategy 2: x402 v2 per-call payment via PayHandler.
		if t.payHandler == nil {
			resp.Body = io.NopCloser(bytes.NewReader(body402))
			return resp, nil
		}

		selected, selErr := SelectRail(pr, t.railSelector)
		if selErr != nil {
			return nil, selErr
		}

		payPayload, payErr := t.payHandler(req.Context(), pr, selected)
		if payErr != nil {
			return nil, fmt.Errorf("holosol: x402 payment handler failed: %s", RedactSessionURL(payErr.Error()))
		}
		if payPayload == nil {
			return nil, fmt.Errorf("holosol: x402 payment handler returned nil payload")
		}
		if payPayload.X402Version == 0 {
			payPayload.X402Version = X402Version
		}
		sigHeader, encErr := EncodeBase64JSON(payPayload)
		if encErr != nil {
			return nil, encErr
		}

		// Strip any stale /s/<token> prefix when retrying with PAYMENT-SIGNATURE so the gateway
		// treats it as a fresh x402 v2 per-call payment rather than a rejected session lookup.
		retryReq := t.prepareAttempt(req, bodyBytes, true, "", sigHeader, true)
		resp, err = t.base.RoundTrip(retryReq)
		if err != nil {
			return nil, fmt.Errorf("holosol: %s", RedactSessionURL(err.Error()))
		}
		t.recordResponse(resp)
		usedToken = t.SessionToken()
	}

	return resp, nil
}

func (t *Transport) recordResponse(resp *http.Response) {
	if resp == nil {
		return
	}
	tel := ParseTelemetry(resp)
	t.mu.Lock()
	t.lastTelemetry = tel
	var newToken string
	if tel.PaymentResponse != nil && strings.TrimSpace(tel.PaymentResponse.SessionToken) != "" {
		cand := strings.TrimSpace(tel.PaymentResponse.SessionToken)
		if cand != t.sessionToken {
			t.sessionToken = cand
			newToken = cand
		}
	}
	t.mu.Unlock()

	if newToken != "" && t.onSessionToken != nil {
		t.onSessionToken(newToken)
	}
	if t.onTelemetry != nil {
		t.onTelemetry(tel)
	}
}

func (t *Transport) prepareAttempt(
	orig *http.Request,
	bodyBytes []byte,
	useBufferedBody bool,
	sessionToken string,
	paymentSignature string,
	stripExistingSession bool,
) *http.Request {
	clone := orig.Clone(orig.Context())
	u := *orig.URL
	clone.URL = &u

	if useBufferedBody {
		if len(bodyBytes) > 0 || orig.Body != nil {
			b := bodyBytes
			clone.Body = io.NopCloser(bytes.NewReader(b))
			clone.ContentLength = int64(len(b))
			clone.GetBody = func() (io.ReadCloser, error) {
				return io.NopCloser(bytes.NewReader(b)), nil
			}
		}
	}

	if t.userAgent != "" && clone.Header.Get("User-Agent") == "" {
		clone.Header.Set("User-Agent", t.userAgent)
	}

	if stripExistingSession {
		clone.URL.Path = stripSessionPrefix(clone.URL.Path)
		clone.URL.RawPath = ""
		clone.Header.Del("Authorization")
		clone.Header.Del(HeaderHolosolSession)
	}

	if sessionToken != "" {
		t.applySessionAuth(clone, sessionToken)
	}
	if paymentSignature != "" {
		clone.Header.Set(HeaderPaymentSignature, paymentSignature)
	}

	return clone
}

func (t *Transport) applySessionAuth(req *http.Request, token string) {
	if token == "" {
		return
	}
	switch t.sessionAuthMode {
	case SessionAuthHeader:
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set(HeaderHolosolSession, token)
	case SessionAuthBoth:
		if rewritten, ok := rewritePathWithSession(req.URL.Path, token); ok {
			req.URL.Path = rewritten
			req.URL.RawPath = ""
		}
		req.Header.Set(HeaderHolosolSession, token)
	default: // SessionAuthPath
		if rewritten, ok := rewritePathWithSession(req.URL.Path, token); ok {
			req.URL.Path = rewritten
			req.URL.RawPath = ""
		} else {
			req.Header.Set("Authorization", "Bearer "+token)
			req.Header.Set(HeaderHolosolSession, token)
		}
	}
}

func hasCallerAuth(req *http.Request) bool {
	if req == nil {
		return false
	}
	if req.Header.Get(HeaderPaymentSignature) != "" ||
		req.Header.Get("Authorization") != "" ||
		req.Header.Get(HeaderHolosolSession) != "" {
		return true
	}
	return extractPathSessionToken(req.URL.Path) != ""
}

func extractPathSessionToken(p string) string {
	if !strings.HasPrefix(p, "/s/") {
		return ""
	}
	rest := strings.TrimPrefix(p, "/s/")
	if rest == "" {
		return ""
	}
	if idx := strings.IndexByte(rest, '/'); idx >= 0 {
		return rest[:idx]
	}
	return rest
}

func rewritePathWithSession(p, token string) (string, bool) {
	if extractPathSessionToken(p) != "" {
		return p, true
	}
	esc := url.PathEscape(token)
	switch {
	case p == "" || p == "/" || p == "/rpc" || p == "/rpc/":
		return "/s/" + esc, true
	case strings.HasPrefix(p, "/evm/") && len(p) > len("/evm/"):
		return "/s/" + esc + p, true
	default:
		return p, false
	}
}

func stripSessionPrefix(p string) string {
	if !strings.HasPrefix(p, "/s/") {
		return p
	}
	rest := strings.TrimPrefix(p, "/s/")
	idx := strings.IndexByte(rest, '/')
	if idx < 0 {
		return "/rpc"
	}
	tail := rest[idx:]
	if tail == "/" || tail == "" {
		return "/rpc"
	}
	return tail
}

func readBoundedBody(rc io.ReadCloser, limit int64) ([]byte, bool, error) {
	if rc == nil {
		return nil, true, nil
	}
	buf, err := io.ReadAll(io.LimitReader(rc, limit+1))
	if err != nil {
		return nil, false, err
	}
	if int64(len(buf)) > limit {
		return buf, false, nil
	}
	return buf, true, nil
}
