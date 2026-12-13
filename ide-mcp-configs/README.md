# Holosol SuperRPC IDE MCP Configs (`xyz.holosol/superrpc`)

Verified 1-click MCP JSON configs and a safe non-destructive installer (`install-mcp.sh`) for **Claude Desktop**, **Cursor**, **Windsurf**, **Cline**, **Zed**, **VS Code**, and **OpenClaw**, pointing to `https://holosol.xyz/mcp` (Streamable HTTP, MCP `2025-03-26`).

## 1-Click Install

### Automatic CLI Installer

```bash
# Install into every IDE detected on this machine (creates .bak backups before modifying)
./install-mcp.sh --detected

# Or pick specific clients
./install-mcp.sh claude-desktop cursor windsurf cline zed vscode openclaw

# Or install workspace-scoped configs for Cursor + VS Code
./install-mcp.sh --workspace . cursor vscode

# Verify live Streamable HTTP handshake + tool catalog against https://holosol.xyz/mcp
./install-mcp.sh --verify
```

### Native IDE Deep Links

- **Cursor:** `cursor://anysphere.cursor-deeplink/mcp/install?name=holosol-superrpc&config=eyJ1cmwiOiJodHRwczovL2hvbG9zb2wueHl6L21jcCJ9`
- **VS Code:** `vscode:mcp/install?%7B%22name%22%3A%22holosol-superrpc%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fholosol.xyz%2Fmcp%22%7D`
- **VS Code Insiders:** `vscode-insiders:mcp/install?%7B%22name%22%3A%22holosol-superrpc%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fholosol.xyz%2Fmcp%22%7D`
- **OpenClaw CLI:**
  ```bash
  openclaw mcp set holosol-superrpc '{"url":"https://holosol.xyz/mcp","transport":"streamable-http"}'
  ```

## Supported Clients & Config Matrix

| Client | Config File in Repo | Root Key | Default Config Path (macOS / Linux) | Transport |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Desktop** | `configs/claude-desktop.mcp.json` | `mcpServers` | `~/Library/Application Support/Claude/claude_desktop_config.json` / `~/.config/Claude/claude_desktop_config.json` | `mcp-remote` stdio bridge to `https://holosol.xyz/mcp` (or add URL directly in Settings > Connectors) |
| **Cursor** | `configs/cursor.mcp.json` | `mcpServers` | `~/.cursor/mcp.json` (or `.cursor/mcp.json`) | Native Streamable HTTP (`url`) |
| **Windsurf** | `configs/windsurf.mcp.json` | `mcpServers` | `~/.codeium/windsurf/mcp_config.json` | Native Streamable HTTP (`serverUrl`) |
| **Cline** | `configs/cline.mcp.json` | `mcpServers` | `~/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json` | Native Streamable HTTP (`type: "streamableHttp"`) |
| **Zed** | `configs/zed.mcp.json` | `context_servers` | `~/.config/zed/settings.json` | Native Streamable HTTP (`url`) |
| **VS Code** | `configs/vscode.mcp.json` | `servers` | `~/Library/Application Support/Code/User/mcp.json` (or `.vscode/mcp.json`) | Native Streamable HTTP (`type: "http"`) |
| **OpenClaw** | `configs/openclaw.mcp.json` | `mcp.servers` | `~/.openclaw/openclaw.json` | Native Streamable HTTP (`transport: "streamable-http"`) |

## Payment Modes: x402 v2 and Zero-SDK `/x402/claim` -> `/s/<token>`

Holosol SuperRPC supports two payment paths across all 14 chains (Solana mainnet plus 13 EVM chains including Robinhood `eip155:4663`):

1. **x402 v2 (default, zero signup):** Point your IDE at `https://holosol.xyz/mcp`. Free discovery, pricing quotes, funnel telemetry, and probe calls (`getHealth`, `getVersion`, `eth_chainId`) return HTTP `200` immediately. Paid JSON-RPC calls return HTTP `402` with a base64 `PAYMENT-REQUIRED` header and settle via `PAYMENT-SIGNATURE`.
2. **Zero-SDK Session URLs (`/x402/claim` -> `/s/<token>`):** Mint a prepaid session token via `POST https://holosol.xyz/x402/claim`, then pass it to `install-mcp.sh` with zero client-side x402 SDK required:
   ```bash
   # Header mode (default): keeps https://holosol.xyz/mcp and attaches X-Holosol-Session header
   ./install-mcp.sh --session-token "$HOLOSOL_SESSION_TOKEN" --detected

   # Optional path mode (for custom proxies supporting /s/<token>/mcp):
   ./install-mcp.sh --session-token "$HOLOSOL_SESSION_TOKEN" --session-mode path cursor vscode

   # Print all 14 chain RPC URLs (both x402 v2 and /s/<token> plain URLs)
   ./install-mcp.sh --print-urls
   ```

All 14 chains and both URL forms are cataloged in `configs/chains.json`:
- **Solana:** `https://holosol.xyz/rpc` | Zero-SDK: `https://holosol.xyz/s/{token}` (10k `getMultipleAccounts`, 10k `getSignatureStatuses`, 10k `getSignaturesForAddress`, 5M `getBlocks`, 500-item batch)
- **13 EVM Chains** (`base`, `ethereum`, `arbitrum`, `optimism`, `polygon`, `avalanche`, `bnb`, `monad`, `sei`, `xlayer`, `hyperevm`, `elysium`, `robinhood`): `https://holosol.xyz/evm/{slug}` | Zero-SDK: `https://holosol.xyz/s/{token}/evm/{slug}` (500k-block `eth_getLogs`)

## Live Verification: Pulse & HX402

- **Live Telemetry & Honest PMF**: [https://holosol.xyz/pulse](https://holosol.xyz/pulse) (`GET https://holosol.xyz/pulse/api/snapshot`)
- **HX402 Token-2022 Genesis Mint**: `CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D` (`curl -sS https://holosol.xyz/api/x402/t22/CbVwNM5WuBhrGbZTc1Yfxy8Ec2r85trYznuZe4uJb24D`)

## MCP Tools Exposed by `https://holosol.xyz/mcp`

- `holosol_chains`: Lists all 14 supported chains with CAIP-2 IDs, endpoints, and uncapped methods.
- `holosol_quote` (`holosol_rpc_quote`): Computes exact real-time dynamic break-even USD/USDC/SOL quotes.
- `holosol_rpc_call`: Runs free probe methods directly or returns a live x402 v2 quote for paid calls across all 14 chains.
- `holosol_pricing`: Live break-even pricing curve and per-method multipliers.
- `holosol_funnel`: Live x402 conversion funnel stages and settlement telemetry.
- `holosol_fleet_stats`: Active backend, RTT, standby bare-metal, and burn vs revenue metrics.

## Uninstall & Safety Guarantees

- Non-destructive JSON/JSONC merging preserves existing MCP servers and unrelated IDE settings (handles `//` and `/* */` comments plus trailing commas in Zed `settings.json` and OpenClaw `openclaw.json`).
- Atomic temp-file replacement with timestamped `.bak` backups on existing files.
- Session tokens are redacted from CLI output and written config files containing session tokens receive `0600` permissions.
- Remove cleanly at any time with `./install-mcp.sh --uninstall --all`.

## Running Tests

```bash
# Offline JSON schema + installer end-to-end tests (isolated temp HOME, never touches real IDE configs)
./tests/run_tests.sh

# Include live https://holosol.xyz/mcp handshake + 14-chain manifest parity check
./tests/run_tests.sh --live
```
