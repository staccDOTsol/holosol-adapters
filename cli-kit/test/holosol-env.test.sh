#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -P -- "$(dirname -- "$0")/.." && pwd)"
ENV_SH="$SCRIPT_DIR/holosol-env.sh"

PASS=0
FAIL=0
TMP_DIR="$(mktemp -d)"
SERVER_PID=""

cleanup() {
  local rc=$?
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
  exit "$rc"
}
trap cleanup EXIT

assert_eq() {
  local got="$1"
  local want="$2"
  local label="$3"
  if [ "$got" = "$want" ]; then
    PASS=$((PASS + 1))
    printf 'PASS: %s\n' "$label"
  else
    FAIL=$((FAIL + 1))
    printf 'FAIL: %s\n  got:  %s\n  want: %s\n' "$label" "$got" "$want" >&2
  fi
}

assert_contains() {
  local haystack="$1"
  local needle="$2"
  local label="$3"
  case "$haystack" in
    *"$needle"*)
      PASS=$((PASS + 1))
      printf 'PASS: %s\n' "$label"
      ;;
    *)
      FAIL=$((FAIL + 1))
      printf 'FAIL: %s\n  missing substring: %s\n  in: %s\n' "$label" "$needle" "$haystack" >&2
      ;;
  esac
}

assert_not_contains() {
  local haystack="$1"
  local needle="$2"
  local label="$3"
  case "$haystack" in
    *"$needle"*)
      FAIL=$((FAIL + 1))
      printf 'FAIL: %s\n  unexpected substring: %s\n' "$label" "$needle" >&2
      ;;
    *)
      PASS=$((PASS + 1))
      printf 'PASS: %s\n' "$label"
      ;;
  esac
}

# Start a local mock Holosol server on an ephemeral port
PORT_FILE="$TMP_DIR/port"
node -e '
const http = require("node:http");
const fs = require("node:fs");
const token = "hs_shell_tok_0123456789abcdef";
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  if (req.method === "POST" && req.url === "/x402/claim") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, sessionToken: token, credits: 50000 }));
    return;
  }
  if (req.method === "POST" && (req.url === "/rpc" || req.url.startsWith("/evm/"))) {
    const reqObj = {
      x402Version: 2,
      accepts: [{ scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "100", extra: { feePayer: "F742C4VfFLQ9zRQyithoj5229ZgtX2WqKCSFKgH2EThq", facilitator: "https://facilitator.payai.network" } }]
    };
    const b64 = Buffer.from(JSON.stringify(reqObj)).toString("base64");
    res.writeHead(402, { "Content-Type": "application/json", "PAYMENT-REQUIRED": b64 });
    res.end(JSON.stringify(reqObj));
    return;
  }
  res.writeHead(404);
  res.end("{}");
});
server.listen(0, "127.0.0.1", () => {
  fs.writeFileSync(process.argv[1], String(server.address().port));
});
' "$PORT_FILE" &
SERVER_PID=$!

for _ in $(seq 1 50); do
  [ -s "$PORT_FILE" ] && break
  sleep 0.05
done
MOCK_PORT="$(cat "$PORT_FILE")"
MOCK_URL="http://127.0.0.1:$MOCK_PORT"
TOKEN="hs_shell_tok_0123456789abcdef"
SOL_SIG="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp11111111111111111111111111111111111111111111111111111111"
EVM_TX="0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

# Create mock CLI binaries to verify exact args + env passed to solana/agave/cast/forge/anvil
MOCK_BIN="$TMP_DIR/bin"
mkdir -p "$MOCK_BIN"
for tool in solana agave-validator solana-test-validator agave-ledger-tool cast forge anvil; do
  cat > "$MOCK_BIN/$tool" <<EOF
#!/usr/bin/env sh
printf 'BIN=%s|ETH_RPC_URL=%s|FOUNDRY_ETH_RPC_URL=%s|ANVIL_FORK_URL=%s|SOLANA_RPC_URL=%s|ARGS=%s\n' \
  "$tool" "\${ETH_RPC_URL:-}" "\${FOUNDRY_ETH_RPC_URL:-}" "\${ANVIL_FORK_URL:-}" "\${SOLANA_RPC_URL:-}" "\$*"
EOF
  chmod +x "$MOCK_BIN/$tool"
done

export HOLOSOL_SOLANA_BIN="$MOCK_BIN/solana"
export HOLOSOL_AGAVE_BIN="$MOCK_BIN/agave-validator"
export HOLOSOL_TEST_VALIDATOR_BIN="$MOCK_BIN/solana-test-validator"
export HOLOSOL_AGAVE_LEDGER_BIN="$MOCK_BIN/agave-ledger-tool"
export HOLOSOL_CAST_BIN="$MOCK_BIN/cast"
export HOLOSOL_FORGE_BIN="$MOCK_BIN/forge"
export HOLOSOL_ANVIL_BIN="$MOCK_BIN/anvil"

# 1. Test eval "$(holosol-env.sh claim solana <sig>)"
eval "$("$ENV_SH" claim solana "$SOL_SIG" --base-url "$MOCK_URL" -q)"
assert_eq "$HOLOSOL_SESSION_TOKEN" "$TOKEN" "claim solana exports HOLOSOL_SESSION_TOKEN"
assert_eq "$SOLANA_RPC_URL" "$MOCK_URL/s/$TOKEN" "claim solana exports SOLANA_RPC_URL"
assert_eq "$RPC_URL" "$MOCK_URL/s/$TOKEN" "claim solana exports RPC_URL"
assert_eq "$ETH_RPC_URL" "$MOCK_URL/s/$TOKEN/evm/base" "claim solana defaults ETH_RPC_URL to base"

# Verify ALL 14 chain exports
for chain in ethereum base arbitrum optimism polygon avalanche bnb monad sei xlayer hyperevm elysium robinhood; do
  upper="$(printf '%s' "$chain" | tr '[:lower:]' '[:upper:]')"
  eval "got_holo=\"\$HOLOSOL_RPC_${upper}\""
  eval "got_cli=\"\$${upper}_RPC_URL\""
  assert_eq "$got_holo" "$MOCK_URL/s/$TOKEN/evm/$chain" "HOLOSOL_RPC_${upper} exported"
  assert_eq "$got_cli" "$MOCK_URL/s/$TOKEN/evm/$chain" "${upper}_RPC_URL exported"
done
assert_eq "$HOLOSOL_RPC_SOLANA" "$MOCK_URL/s/$TOKEN" "HOLOSOL_RPC_SOLANA exported"

# 2. Test claim on EVM chain (robinhood via alias 4663)
eval "$("$ENV_SH" claim 4663 "$EVM_TX" --base-url "$MOCK_URL" -q)"
assert_eq "$HOLOSOL_ACTIVE_CHAIN" "robinhood" "claim 4663 resolves to robinhood"
assert_eq "$ETH_RPC_URL" "$MOCK_URL/s/$TOKEN/evm/robinhood" "claim 4663 sets ETH_RPC_URL"
assert_eq "$FOUNDRY_ETH_RPC_URL" "$MOCK_URL/s/$TOKEN/evm/robinhood" "claim 4663 sets FOUNDRY_ETH_RPC_URL"
assert_eq "$ANVIL_FORK_URL" "$MOCK_URL/s/$TOKEN/evm/robinhood" "claim 4663 sets ANVIL_FORK_URL"

# 3. Test switch <chain>
eval "$("$ENV_SH" switch arbitrum)"
assert_eq "$HOLOSOL_ACTIVE_CHAIN" "arbitrum" "switch arbitrum updates HOLOSOL_ACTIVE_CHAIN"
assert_eq "$ETH_RPC_URL" "$MOCK_URL/s/$TOKEN/evm/arbitrum" "switch arbitrum updates ETH_RPC_URL"
assert_eq "$FOUNDRY_ETH_RPC_URL" "$MOCK_URL/s/$TOKEN/evm/arbitrum" "switch arbitrum updates FOUNDRY_ETH_RPC_URL"

# 4. Test tool wrappers (solana, solana-config, agave, cast, forge, anvil)
out_sol="$("$ENV_SH" solana slot)"
assert_contains "$out_sol" "BIN=solana|" "solana wrapper invokes solana-cli"
assert_contains "$out_sol" "ARGS=--url $MOCK_URL/s/$TOKEN slot" "solana wrapper passes --url /s/<token>"

out_cfg="$("$ENV_SH" solana-config)"
assert_contains "$out_cfg" "ARGS=config set --url $MOCK_URL/s/$TOKEN --ws wss://rpc.holosol.xyz/ws" "solana-config sets url + ws"

out_agave="$("$ENV_SH" agave monitor)"
assert_contains "$out_agave" "BIN=agave-validator|" "agave wrapper invokes agave-validator"
assert_contains "$out_agave" "ARGS=--url $MOCK_URL/s/$TOKEN monitor" "agave wrapper passes --url /s/<token>"

out_tv="$("$ENV_SH" agave test-validator --clone Vote111111111111111111111111111111111111111)"
assert_contains "$out_tv" "BIN=solana-test-validator|" "agave test-validator invokes solana-test-validator"
assert_contains "$out_tv" "ARGS=--url $MOCK_URL/s/$TOKEN --clone Vote111111111111111111111111111111111111111" "agave test-validator forwards --url + --clone"

out_cast="$("$ENV_SH" cast base block-number)"
assert_contains "$out_cast" "BIN=cast|ETH_RPC_URL=$MOCK_URL/s/$TOKEN/evm/base|" "cast wrapper targets explicit base chain"
assert_contains "$out_cast" "ARGS=block-number" "cast wrapper shifts chain arg"

out_forge="$("$ENV_SH" forge 4663 test --match-test testFork)"
assert_contains "$out_forge" "BIN=forge|ETH_RPC_URL=$MOCK_URL/s/$TOKEN/evm/robinhood|" "forge wrapper resolves 4663 -> robinhood"
assert_contains "$out_forge" "ARGS=test --match-test testFork" "forge wrapper forwards args"

out_anvil="$("$ENV_SH" anvil optimism --port 8545)"
assert_contains "$out_anvil" "BIN=anvil|" "anvil wrapper invokes anvil"
assert_contains "$out_anvil" "ARGS=--fork-url $MOCK_URL/s/$TOKEN/evm/optimism --port 8545" "anvil wrapper injects --fork-url for optimism"

# 5. Test status masks session token (no accidental secret print)
out_status="$("$ENV_SH" status)"
assert_not_contains "$out_status" "$TOKEN" "status masks full session token"
assert_contains "$out_status" "hs_s...cdef" "status displays masked token prefix/suffix"

# 6. Test foundry-toml and x402-quote
out_toml="$("$ENV_SH" foundry-toml)"
assert_contains "$out_toml" "robinhood = \"$MOCK_URL/s/$TOKEN/evm/robinhood\"" "foundry-toml includes robinhood endpoint"
out_quote="$("$ENV_SH" x402-quote solana getSlot --base-url "$MOCK_URL")"
assert_contains "$out_quote" '"x402Version": 2' "x402-quote decodes x402Version 2"

# 7. Test sourcing in bash and zsh
bash_sourced="$(bash -c "source '$ENV_SH' && eval \"\$(holosol-env claim base '$EVM_TX' --base-url '$MOCK_URL' -q)\" && printf '%s' \"\$ETH_RPC_URL\"")"
assert_eq "$bash_sourced" "$MOCK_URL/s/$TOKEN/evm/base" "source holosol-env.sh works in bash"

if command -v zsh >/dev/null 2>&1; then
  zsh_sourced="$(zsh -c "source '$ENV_SH' && eval \"\$(holosol-env claim monad '$EVM_TX' --base-url '$MOCK_URL' -q)\" && printf '%s' \"\$ETH_RPC_URL\"")"
  assert_eq "$zsh_sourced" "$MOCK_URL/s/$TOKEN/evm/monad" "source holosol-env.sh works in zsh"
fi

# 8. Test unset cleans up environment
eval "$("$ENV_SH" unset)"
assert_eq "${HOLOSOL_SESSION_TOKEN:-}" "" "unset clears HOLOSOL_SESSION_TOKEN"
assert_eq "${SOLANA_RPC_URL:-}" "" "unset clears SOLANA_RPC_URL"
assert_eq "${ETH_RPC_URL:-}" "" "unset clears ETH_RPC_URL"
assert_eq "${ROBINHOOD_RPC_URL:-}" "" "unset clears ROBINHOOD_RPC_URL"

printf '\nShell suite summary: %d PASS, %d FAIL\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
