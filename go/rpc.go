package holosol

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync/atomic"
)

// RPCError represents a JSON-RPC 2.0 error object returned by an RPC node.
type RPCError struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *RPCError) Error() string {
	if e == nil {
		return "<nil>"
	}
	return fmt.Sprintf("jsonrpc error %d: %s", e.Code, RedactSessionURL(e.Message))
}

// RPCRequest is a JSON-RPC 2.0 request envelope.
type RPCRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      any    `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

// RPCResponse is a JSON-RPC 2.0 response envelope.
type RPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// RPCClient is a minimal zero-dependency JSON-RPC 2.0 client backed by a Holosol http.Client.
// For full typed Ethereum or Solana clients, plug holosol.NewHTTPClient(...) directly into
// go-ethereum/ethclient or solana-go/rpc instead.
type RPCClient struct {
	Endpoint   string
	HTTPClient *http.Client
	nextID     atomic.Uint64
}

// NewRPCClient constructs a zero-dep JSON-RPC 2.0 client for any of the 14 Holosol chains.
func NewRPCClient(chain string, opts ...Option) (*RPCClient, error) {
	endpoint, err := ChainURL(chain)
	if err != nil {
		return nil, err
	}
	return &RPCClient{
		Endpoint:   endpoint,
		HTTPClient: NewHTTPClient(opts...),
	}, nil
}

// NewRPCClientWithEndpoint constructs a zero-dep JSON-RPC 2.0 client for an explicit endpoint
// (including Zero-SDK /s/<token> URLs or custom staging origins).
func NewRPCClientWithEndpoint(endpoint string, opts ...Option) *RPCClient {
	return &RPCClient{
		Endpoint:   endpoint,
		HTTPClient: NewHTTPClient(opts...),
	}
}

func (c *RPCClient) httpClient() *http.Client {
	if c != nil && c.HTTPClient != nil {
		return c.HTTPClient
	}
	return http.DefaultClient
}

// Call executes a single JSON-RPC 2.0 method and decodes its result into out (if non-nil).
func (c *RPCClient) Call(ctx context.Context, method string, params any, out any) error {
	id := c.nextID.Add(1)
	if params == nil {
		params = []any{}
	}
	payload, err := json.Marshal(RPCRequest{
		JSONRPC: "2.0",
		ID:      id,
		Method:  method,
		Params:  params,
	})
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return fmt.Errorf("holosol: read rpc response: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("holosol: rpc HTTP %d: %s", resp.StatusCode, RedactSessionURL(string(raw)))
	}

	var rpcResp RPCResponse
	if err := json.Unmarshal(raw, &rpcResp); err != nil {
		return fmt.Errorf("holosol: decode rpc response: %w", err)
	}
	if rpcResp.Error != nil {
		return rpcResp.Error
	}
	if out != nil && len(rpcResp.Result) > 0 {
		if err := json.Unmarshal(rpcResp.Result, out); err != nil {
			return fmt.Errorf("holosol: decode rpc result: %w", err)
		}
	}
	return nil
}

// BatchCall sends a JSON-RPC 2.0 batch array (up to 500 items on Holosol SuperRPC).
func (c *RPCClient) BatchCall(ctx context.Context, items []RPCRequest) ([]RPCResponse, error) {
	batch := make([]RPCRequest, len(items))
	for i, item := range items {
		item.JSONRPC = "2.0"
		if item.ID == nil {
			item.ID = c.nextID.Add(1)
		}
		if item.Params == nil {
			item.Params = []any{}
		}
		batch[i] = item
	}
	payload, err := json.Marshal(batch)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Endpoint, bytes.NewReader(payload))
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

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	if err != nil {
		return nil, fmt.Errorf("holosol: read rpc batch response: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("holosol: rpc batch HTTP %d: %s", resp.StatusCode, RedactSessionURL(string(raw)))
	}

	var results []RPCResponse
	if err := json.Unmarshal(raw, &results); err != nil {
		return nil, fmt.Errorf("holosol: decode rpc batch response: %w", err)
	}
	return results, nil
}
