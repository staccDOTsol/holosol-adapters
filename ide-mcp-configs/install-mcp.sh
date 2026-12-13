#!/usr/bin/env bash
# Holosol SuperRPC (xyz.holosol/superrpc) 1-click MCP installer
# Targets: claude-desktop, cursor, windsurf, cline, zed, vscode, openclaw
# Supports both x402 v2 (https://holosol.xyz/mcp) and Zero-SDK /x402/claim -> /s/<token>

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIGS_DIR="${SCRIPT_DIR}/configs"

DEFAULT_ENDPOINT="https://holosol.xyz/mcp"
ENDPOINT="${HOLOSOL_MCP_ENDPOINT:-$DEFAULT_ENDPOINT}"
SERVER_NAME="holosol-superrpc"
SESSION_TOKEN="${HOLOSOL_SESSION_TOKEN:-}"
SESSION_MODE="header"
WORKSPACE_DIR=""
DRY_RUN=0
UNINSTALL=0
VERIFY=0
LIST_ONLY=0
PRINT_URLS=0
REVEAL_TOKEN=0
BACKUP=1
INSTALL_ALL=0
INSTALL_DETECTED=0

ALL_CLIENTS=(claude-desktop cursor windsurf cline zed vscode openclaw)
TARGETS=()

usage() {
  cat <<'EOF'
Holosol SuperRPC MCP Installer (xyz.holosol/superrpc)

Usage:
  ./install-mcp.sh [options] [client ...]

Clients:
  claude-desktop   Claude Desktop (via mcp-remote stdio bridge)
  cursor           Cursor (~/.cursor/mcp.json or <workspace>/.cursor/mcp.json)
  windsurf         Windsurf (~/.codeium/windsurf/mcp_config.json)
  cline            Cline VS Code extension (cline_mcp_settings.json)
  zed              Zed editor (~/.config/zed/settings.json)
  vscode           VS Code (User mcp.json or <workspace>/.vscode/mcp.json)
  openclaw         OpenClaw (~/.openclaw/openclaw.json)

Options:
  --all                    Install into all 7 supported clients
  --detected               Install only into clients detected on this machine
  --workspace <dir>        Write workspace-scoped config (cursor, vscode)
  --endpoint <url>         Override MCP endpoint (default: https://holosol.xyz/mcp)
  --session-token <tok>    Zero-SDK session token from POST /x402/claim
  --session-mode <mode>    header (default: X-Holosol-Session on /mcp) or path (/s/<token>/mcp)
  --server-name <name>     MCP server key name (default: holosol-superrpc)
  --uninstall              Remove holosol-superrpc from selected client configs
  --dry-run                Show planned changes without modifying any files
  --no-backup              Skip .bak backup when modifying existing config files
  --verify                 Verify live MCP Streamable HTTP initialize + tools/list
  --list                   List supported clients and resolved config paths
  --print-urls             Print all 14 chain URLs (x402 v2 + Zero-SDK /s/<token>)
  --reveal-token           Allow --print-urls to interpolate --session-token verbatim
  -h, --help               Show this help text

Examples:
  ./install-mcp.sh --detected
  ./install-mcp.sh cursor vscode zed
  ./install-mcp.sh --workspace . cursor vscode
  ./install-mcp.sh --session-token "$HOLOSOL_SESSION_TOKEN" cursor claude-desktop
  ./install-mcp.sh --verify
  ./install-mcp.sh --uninstall --all
EOF
}

normalize_client() {
  case "$1" in
    claude|claude-desktop|claude_desktop) echo "claude-desktop" ;;
    cursor) echo "cursor" ;;
    windsurf) echo "windsurf" ;;
    cline) echo "cline" ;;
    zed) echo "zed" ;;
    vscode|vs-code|code) echo "vscode" ;;
    openclaw|open-claw) echo "openclaw" ;;
    *)
      echo "Error: unknown client '$1'. Valid clients: ${ALL_CLIENTS[*]}" >&2
      exit 2
      ;;
  esac
}

detect_os() {
  case "$(uname -s)" in
    Darwin) echo "darwin" ;;
    Linux) echo "linux" ;;
    MINGW*|MSYS*|CYGWIN*) echo "win32" ;;
    *) echo "linux" ;;
  esac
}

OS_NAME="$(detect_os)"

resolve_config_path() {
  local client="$1"
  local home_dir="${HOME}"
  local appdata_dir="${APPDATA:-${home_dir}/AppData/Roaming}"

  if [[ -n "$WORKSPACE_DIR" ]]; then
    case "$client" in
      cursor) echo "${WORKSPACE_DIR}/.cursor/mcp.json"; return 0 ;;
      vscode) echo "${WORKSPACE_DIR}/.vscode/mcp.json"; return 0 ;;
      *)
        echo "Error: --workspace only applies to 'cursor' and 'vscode' (got '$client')." >&2
        exit 2
        ;;
    esac
  fi

  case "$client" in
    claude-desktop)
      case "$OS_NAME" in
        darwin) echo "${home_dir}/Library/Application Support/Claude/claude_desktop_config.json" ;;
        win32)  echo "${appdata_dir}/Claude/claude_desktop_config.json" ;;
        *)      echo "${home_dir}/.config/Claude/claude_desktop_config.json" ;;
      esac
      ;;
    cursor)
      echo "${home_dir}/.cursor/mcp.json"
      ;;
    windsurf)
      echo "${home_dir}/.codeium/windsurf/mcp_config.json"
      ;;
    cline)
      case "$OS_NAME" in
        darwin) echo "${home_dir}/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json" ;;
        win32)  echo "${appdata_dir}/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json" ;;
        *)      echo "${home_dir}/.config/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json" ;;
      esac
      ;;
    zed)
      case "$OS_NAME" in
        win32) echo "${appdata_dir}/Zed/settings.json" ;;
        *)     echo "${home_dir}/.config/zed/settings.json" ;;
      esac
      ;;
    vscode)
      case "$OS_NAME" in
        darwin) echo "${home_dir}/Library/Application Support/Code/User/mcp.json" ;;
        win32)  echo "${appdata_dir}/Code/User/mcp.json" ;;
        *)      echo "${home_dir}/.config/Code/User/mcp.json" ;;
      esac
      ;;
    openclaw)
      echo "${home_dir}/.openclaw/openclaw.json"
      ;;
  esac
}

is_client_detected() {
  local client="$1"
  local cfg_path
  cfg_path="$(resolve_config_path "$client")"
  local parent_dir
  parent_dir="$(dirname "$cfg_path")"
  if [[ -f "$cfg_path" || -d "$parent_dir" ]]; then
    return 0
  fi
  # For Cline, check parent extension folder if settings subdir is not created yet
  if [[ "$client" == "cline" ]]; then
    local ext_dir
    ext_dir="$(dirname "$parent_dir")"
    [[ -d "$ext_dir" ]] && return 0
  fi
  return 1
}

redact_url() {
  local url="$1"
  if [[ -n "$SESSION_TOKEN" ]]; then
    echo "${url//$SESSION_TOKEN/<redacted>}"
  else
    echo "$url"
  fi
}

effective_endpoint() {
  local base="$ENDPOINT"
  if [[ -n "$SESSION_TOKEN" && "$SESSION_MODE" == "path" ]]; then
    # Normalize https://holosol.xyz/mcp -> https://holosol.xyz/s/<token>/mcp
    if [[ "$base" == */mcp ]]; then
      echo "${base%/mcp}/s/${SESSION_TOKEN}/mcp"
    else
      echo "${base%/}/s/${SESSION_TOKEN}/mcp"
    fi
  else
    echo "$base"
  fi
}

require_python() {
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: python3 is required for safe JSON/JSONC merging." >&2
    exit 1
  fi
}

verify_live_mcp() {
  local url
  url="$(effective_endpoint)"
  local display_url
  display_url="$(redact_url "$url")"
  echo "Verifying live MCP endpoint: ${display_url}"

  require_python
  python3 - "$url" "$SESSION_TOKEN" "$SESSION_MODE" <<'PY'
import json
import sys
import urllib.request
import urllib.error

url, token, mode = sys.argv[1], sys.argv[2], sys.argv[3]

def rpc(req_id, method, params):
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "User-Agent": "holosol-ide-mcp-installer/1.0",
    }
    if token and mode == "header":
        headers["X-Holosol-Session"] = token
    body = json.dumps({
        "jsonrpc": "2.0",
        "id": req_id,
        "method": method,
        "params": params,
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=12) as resp:
        status = resp.status
        raw = resp.read().decode("utf-8")
        if status != 200:
            raise RuntimeError(f"HTTP {status} for {method}")
        return json.loads(raw)

try:
    init_res = rpc(1, "initialize", {
        "protocolVersion": "2025-03-26",
        "capabilities": {},
        "clientInfo": {"name": "holosol-mcp-installer", "version": "1.0.0"},
    })
    info = init_res.get("result", {}).get("serverInfo", {})
    proto = init_res.get("result", {}).get("protocolVersion")
    if not proto:
        raise RuntimeError(f"Missing protocolVersion in initialize response: {init_res}")

    tools_res = rpc(2, "tools/list", {})
    tools = tools_res.get("result", {}).get("tools", [])
    tool_names = [t.get("name") for t in tools]
    required = {"holosol_chains", "holosol_quote", "holosol_rpc_call"}
    missing = sorted(required - set(tool_names))
    if missing:
        raise RuntimeError(f"Missing expected MCP tools: {missing}")

    print(f"OK: server={info.get('name', 'unknown')}@{info.get('version', '?')} protocol={proto} tools={len(tool_names)} ({', '.join(tool_names)})")
except Exception as exc:
    print(f"FAIL: MCP verification failed: {exc}", file=sys.stderr)
    sys.exit(1)
PY
}

print_chain_urls() {
  require_python
  python3 - "${CONFIGS_DIR}/chains.json" "$SESSION_TOKEN" "$REVEAL_TOKEN" <<'PY'
import json
import sys

chains_path, token, reveal = sys.argv[1], sys.argv[2], sys.argv[3] == "1"
with open(chains_path, "r", encoding="utf-8") as fh:
    data = json.load(fh)

tok_display = token if (token and reveal) else "{token}"
print(f"Holosol SuperRPC ({data['registryId']}) - {data['count']} Chains")
print(f"  MCP (x402 v2):      {data['mcpEndpoint']}")
print(f"  MCP (Zero-SDK Hdr): {data['zeroSdkClaim']['sessionMcpEndpoint']}  ({data['zeroSdkClaim']['sessionHeader']}: {tok_display})")
print(f"  Zero-SDK Claim:     POST {data['zeroSdkClaim']['claimEndpoint']}")
print(f"  x402 Manifest:      {data['x402Manifest']}")
print("")
print(f"{'CHAIN':<12} {'CAIP-2':<42} {'X402 V2 RPC':<36} {'ZERO-SDK /s/<token> RPC'}")
for c in data["chains"]:
    zero_url = c["zeroSdkRpcTemplate"].replace("{token}", tok_display)
    print(f"{c['slug']:<12} {c['caip2']:<42} {c['rpcEndpoint']:<36} {zero_url}")
PY
}

apply_client_change() {
  local client="$1"
  local cfg_path
  cfg_path="$(resolve_config_path "$client")"
  local url
  url="$(effective_endpoint)"
  local template_file="${CONFIGS_DIR}/${client}.mcp.json"

  require_python
  python3 - "$client" "$cfg_path" "$template_file" "$SERVER_NAME" "$url" "$SESSION_TOKEN" "$SESSION_MODE" "$DRY_RUN" "$UNINSTALL" "$BACKUP" <<'PY'
import copy
import json
import os
import shutil
import sys
import tempfile
import time

(
    client,
    cfg_path,
    template_file,
    server_name,
    endpoint_url,
    session_token,
    session_mode,
    dry_run_s,
    uninstall_s,
    backup_s,
) = sys.argv[1:11]

dry_run = dry_run_s == "1"
uninstall = uninstall_s == "1"
do_backup = backup_s == "1"

ROOT_PATHS = {
    "claude-desktop": ["mcpServers"],
    "cursor": ["mcpServers"],
    "windsurf": ["mcpServers"],
    "cline": ["mcpServers"],
    "zed": ["context_servers"],
    "vscode": ["servers"],
    "openclaw": ["mcp", "servers"],
}

def strip_jsonc(text):
    """Strip // comments, /* */ comments, and trailing commas outside string literals."""
    out = []
    i = 0
    n = len(text)
    in_str = False
    esc = False
    while i < n:
        ch = text[i]
        if in_str:
            out.append(ch)
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            i += 1
            continue
        if ch == '"':
            in_str = True
            out.append(ch)
            i += 1
            continue
        if ch == "/" and i + 1 < n and text[i + 1] == "/":
            i += 2
            while i < n and text[i] != "\n":
                i += 1
            continue
        if ch == "/" and i + 1 < n and text[i + 1] == "*":
            i += 2
            while i + 1 < n and not (text[i] == "*" and text[i + 1] == "/"):
                i += 1
            i += 2
            continue
        out.append(ch)
        i += 1

    cleaned = "".join(out)
    # Remove trailing commas before } or ] outside strings
    res = []
    in_str = False
    esc = False
    i = 0
    m = len(cleaned)
    while i < m:
        ch = cleaned[i]
        if in_str:
            res.append(ch)
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            i += 1
            continue
        if ch == '"':
            in_str = True
            res.append(ch)
            i += 1
            continue
        if ch == ",":
            j = i + 1
            while j < m and cleaned[j] in " \t\r\n":
                j += 1
            if j < m and cleaned[j] in "}]":
                i += 1
                continue
        res.append(ch)
        i += 1
    return "".join(res)

def load_existing(path):
    if not os.path.exists(path):
        return {}
    with open(path, "r", encoding="utf-8") as fh:
        raw = fh.read()
    if not raw.strip():
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = json.loads(strip_jsonc(raw))
    if not isinstance(parsed, dict):
        raise RuntimeError(f"Existing config {path} root is not a JSON object")
    return parsed

def build_entry():
    with open(template_file, "r", encoding="utf-8") as fh:
        tpl = json.load(fh)
    node = tpl
    for key in ROOT_PATHS[client]:
        node = node[key]
    entry = copy.deepcopy(node["holosol-superrpc"])

    if client == "claude-desktop":
        args = ["-y", "mcp-remote", endpoint_url]
        if session_token and session_mode == "header":
            args.extend(["--header", f"X-Holosol-Session:{session_token}"])
        entry["args"] = args
    elif client == "windsurf":
        entry["serverUrl"] = endpoint_url
        if session_token and session_mode == "header":
            entry["headers"] = {"X-Holosol-Session": session_token}
    else:
        entry["url"] = endpoint_url
        if session_token and session_mode == "header":
            entry["headers"] = {"X-Holosol-Session": session_token}
    return entry

def redact_obj(obj):
    if not session_token:
        return obj
    s = json.dumps(obj, indent=2)
    return json.loads(s.replace(session_token, "<redacted>"))

data = load_existing(cfg_path)
path_keys = ROOT_PATHS[client]

if uninstall:
    cur = data
    found = True
    for k in path_keys:
        if isinstance(cur, dict) and k in cur and isinstance(cur[k], dict):
            cur = cur[k]
        else:
            found = False
            break
    if not found or server_name not in cur:
        print(f"[skip] {client}: '{server_name}' not present in {cfg_path}")
        sys.exit(0)
    del cur[server_name]
    if dry_run:
        print(f"[dry-run] {client}: would remove '{server_name}' from {cfg_path}")
        sys.exit(0)
else:
    entry = build_entry()
    cur = data
    for k in path_keys:
        if k not in cur or not isinstance(cur[k], dict):
            cur[k] = {}
        cur = cur[k]
    cur[server_name] = entry
    if dry_run:
        safe_entry = redact_obj(entry)
        print(f"[dry-run] {client}: would write '{server_name}' into {cfg_path}")
        print(json.dumps({server_name: safe_entry}, indent=2))
        sys.exit(0)

parent = os.path.dirname(cfg_path)
os.makedirs(parent, exist_ok=True)

if do_backup and os.path.exists(cfg_path):
    ts = time.strftime("%Y%m%d%H%M%S")
    bak_path = f"{cfg_path}.bak.{ts}"
    shutil.copy2(cfg_path, bak_path)

fd, tmp_path = tempfile.mkstemp(prefix=".holosol-mcp.", suffix=".tmp", dir=parent)
try:
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
        fh.write("\n")
    if session_token:
        os.chmod(tmp_path, 0o600)
    os.replace(tmp_path, cfg_path)
finally:
    if os.path.exists(tmp_path):
        os.unlink(tmp_path)

action = "removed" if uninstall else "installed"
print(f"[ok] {client}: {action} '{server_name}' -> {cfg_path}")
PY
}

# Parse CLI flags
while [[ $# -gt 0 ]]; do
  case "$1" in
    --all) INSTALL_ALL=1; shift ;;
    --detected) INSTALL_DETECTED=1; shift ;;
    --workspace)
      [[ $# -lt 2 ]] && { echo "Error: --workspace requires a directory" >&2; exit 2; }
      WORKSPACE_DIR="$2"; shift 2 ;;
    --endpoint)
      [[ $# -lt 2 ]] && { echo "Error: --endpoint requires a URL" >&2; exit 2; }
      ENDPOINT="$2"; shift 2 ;;
    --session-token)
      [[ $# -lt 2 ]] && { echo "Error: --session-token requires a token" >&2; exit 2; }
      SESSION_TOKEN="$2"; shift 2 ;;
    --session-mode)
      [[ $# -lt 2 ]] && { echo "Error: --session-mode requires 'path' or 'header'" >&2; exit 2; }
      SESSION_MODE="$2"
      if [[ "$SESSION_MODE" != "path" && "$SESSION_MODE" != "header" ]]; then
        echo "Error: --session-mode must be 'path' or 'header'" >&2
        exit 2
      fi
      shift 2 ;;
    --server-name)
      [[ $# -lt 2 ]] && { echo "Error: --server-name requires a name" >&2; exit 2; }
      SERVER_NAME="$2"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --no-backup) BACKUP=0; shift ;;
    --verify) VERIFY=1; shift ;;
    --list) LIST_ONLY=1; shift ;;
    --print-urls) PRINT_URLS=1; shift ;;
    --reveal-token) REVEAL_TOKEN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    -*)
      echo "Error: unknown option '$1'" >&2
      usage >&2
      exit 2 ;;
    *)
      TARGETS+=("$(normalize_client "$1")")
      shift ;;
  esac
done

if [[ "$LIST_ONLY" -eq 1 ]]; then
  echo "Supported clients (OS: ${OS_NAME}):"
  for c in "${ALL_CLIENTS[@]}"; do
    p="$(resolve_config_path "$c")"
    status="not detected"
    if is_client_detected "$c"; then
      status="detected"
    fi
    printf "  %-16s [%-12s] %s\n" "$c" "$status" "$p"
  done
  exit 0
fi

if [[ "$PRINT_URLS" -eq 1 ]]; then
  print_chain_urls
  exit 0
fi

if [[ "$VERIFY" -eq 1 && ${#TARGETS[@]} -eq 0 && "$INSTALL_ALL" -eq 0 && "$INSTALL_DETECTED" -eq 0 ]]; then
  verify_live_mcp
  exit 0
fi

if [[ "$INSTALL_ALL" -eq 1 ]]; then
  TARGETS=("${ALL_CLIENTS[@]}")
elif [[ "$INSTALL_DETECTED" -eq 1 ]]; then
  for c in "${ALL_CLIENTS[@]}"; do
    if is_client_detected "$c"; then
      TARGETS+=("$c")
    fi
  done
  if [[ ${#TARGETS[@]} -eq 0 ]]; then
    echo "No supported IDE config directories detected. Pass --all or explicit client names (e.g., cursor vscode)." >&2
    exit 1
  fi
fi

if [[ ${#TARGETS[@]} -eq 0 ]]; then
  usage >&2
  exit 2
fi

for client in "${TARGETS[@]}"; do
  apply_client_change "$client"
done

if [[ "$VERIFY" -eq 1 ]]; then
  verify_live_mcp
fi
