#!/usr/bin/env sh
# holosol-env.sh: 1-liner CLI kit for solana-cli, agave, cast, forge, anvil
#
# Usage:
#   eval "$(./holosol-env.sh claim <chain> <txHash>)"
#   eval "$(./holosol-env.sh use <sessionToken> [chain])"
#   eval "$(./holosol-env.sh switch <chain>)"
#   ./holosol-env.sh solana slot
#   ./holosol-env.sh cast base block-number
#   ./holosol-env.sh forge robinhood test --fork-url "$ROBINHOOD_RPC_URL"
#   ./holosol-env.sh anvil arbitrum
#   ./holosol-env.sh agave test-validator --clone <pubkey>
#
# Or source to register the `holosol-env` shell function in bash/zsh/sh:
#   source ./holosol-env.sh
#   eval "$(holosol-env claim base 0x...)"

_holosol_resolve_script_dir() {
  _src=""
  if [ -n "${ZSH_VERSION:-}" ]; then
    # shellcheck disable=SC2296
    _src="$(eval 'printf "%s" "${(%):-%x}"')"
  elif [ -n "${BASH_VERSION:-}" ]; then
    _src="$(eval 'printf "%s" "${BASH_SOURCE[0]}"')"
  else
    _src="$0"
  fi
  if [ -z "$_src" ] || [ ! -e "$_src" ]; then
    if [ -n "${HOLOSOL_CLI_KIT_DIR:-}" ]; then
      printf '%s\n' "$HOLOSOL_CLI_KIT_DIR"
      return 0
    fi
    pwd
    return 0
  fi
  while [ -L "$_src" ]; do
    _dir="$(CDPATH='' cd -P -- "$(dirname -- "$_src")" && pwd)"
    _link="$(readlink -- "$_src")"
    case "$_link" in
      /*) _src="$_link" ;;
      *)  _src="$_dir/$_link" ;;
    esac
  done
  CDPATH='' cd -P -- "$(dirname -- "$_src")" && pwd
}

HOLOSOL_CLI_KIT_DIR="${HOLOSOL_CLI_KIT_DIR:-$(_holosol_resolve_script_dir)}"

_holosol_claim_bin() {
  if [ -f "$HOLOSOL_CLI_KIT_DIR/holosol-claim.mjs" ]; then
    printf '%s\n' "$HOLOSOL_CLI_KIT_DIR/holosol-claim.mjs"
    return 0
  fi
  echo "[holosol-env] error: holosol-claim.mjs not found in $HOLOSOL_CLI_KIT_DIR" >&2
  return 1
}

_holosol_canonical_evm_chain() {
  _raw="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  case "$_raw" in
    ethereum|eth|mainnet|1|0x1|eip155:1) echo "ethereum" ;;
    base|8453|0x2105|eip155:8453) echo "base" ;;
    arbitrum|arb|arb1|arbitrum-one|42161|0xa4b1|eip155:42161) echo "arbitrum" ;;
    optimism|op|op-mainnet|10|0xa|eip155:10) echo "optimism" ;;
    polygon|matic|pol|polygon-pos|137|0x89|eip155:137) echo "polygon" ;;
    avalanche|avax|c-chain|43114|0xa86a|eip155:43114) echo "avalanche" ;;
    bnb|bsc|binance|56|0x38|eip155:56) echo "bnb" ;;
    monad|mon|143|0x8f|eip155:143) echo "monad" ;;
    sei|sei-evm|1329|0x531|eip155:1329) echo "sei" ;;
    xlayer|x-layer|okx|okb|196|0xc4|eip155:196) echo "xlayer" ;;
    hyperevm|hyper|hype|999|0x3e7|eip155:999) echo "hyperevm" ;;
    elysium|els|99901|0x1863d|eip155:99901) echo "elysium" ;;
    robinhood|rh|robinhood-chain|4663|0x1237|eip155:4663) echo "robinhood" ;;
    *) return 1 ;;
  esac
}

_holosol_evm_url_for_chain() {
  _slug="$1"
  _base="${HOLOSOL_BASE_URL:-https://holosol.xyz}"
  _base="${_base%/}"
  if [ -n "${HOLOSOL_SESSION_TOKEN:-}" ]; then
    printf '%s/s/%s/evm/%s\n' "$_base" "$HOLOSOL_SESSION_TOKEN" "$_slug"
    return 0
  fi
  _upper="$(printf '%s' "$_slug" | tr '[:lower:]' '[:upper:]')"
  _var="HOLOSOL_RPC_${_upper}"
  eval "_val=\"\${${_var}:-}\""
  if [ -n "$_val" ]; then
    printf '%s\n' "$_val"
    return 0
  fi
  printf '%s/evm/%s\n' "$_base" "$_slug"
}

_holosol_solana_url() {
  if [ -n "${SOLANA_RPC_URL:-}" ]; then
    printf '%s\n' "$SOLANA_RPC_URL"
    return 0
  fi
  _base="${HOLOSOL_BASE_URL:-https://holosol.xyz}"
  _base="${_base%/}"
  if [ -n "${HOLOSOL_SESSION_TOKEN:-}" ]; then
    printf '%s/s/%s\n' "$_base" "$HOLOSOL_SESSION_TOKEN"
    return 0
  fi
  printf '%s/rpc\n' "$_base"
}

_holosol_mask_url() {
  _u="$1"
  if [ -n "${HOLOSOL_SESSION_TOKEN:-}" ]; then
    _tok="$HOLOSOL_SESSION_TOKEN"
    _len="${#_tok}"
    if [ "$_len" -gt 10 ]; then
      _prefix="$(printf '%s' "$_tok" | cut -c1-4)"
      _suffix="$(printf '%s' "$_tok" | cut -c$((_len - 3))-"$_len")"
      _masked="${_prefix}...${_suffix}"
    else
      _masked="***"
    fi
    printf '%s' "$_u" | sed "s|$_tok|$_masked|g"
    return 0
  fi
  printf '%s' "$_u"
}

_holosol_print_help() {
  cat <<'EOF'
holosol-env: 1-liner CLI kit for solana-cli, agave, cast, forge, and anvil

Zero-SDK Plain-URL Session (all 14 chains, works in unmodified CLIs):
  eval "$(holosol-env claim <chain> <txHash>)"     Claim on-chain deposit -> export /s/<token> URLs
  eval "$(holosol-env use <token> [chain])"        Export all 14 /s/<token> URLs from existing token
  eval "$(holosol-env switch <chain>)"             Switch active ETH_RPC_URL / FOUNDRY_ETH_RPC_URL / RPC_URL
  eval "$(holosol-env unset)"                      Unset all Holosol & RPC environment variables
  holosol-env foundry-toml [token]                 Emit [rpc_endpoints] block for foundry.toml
  holosol-env deposit-info [chain]                 Show Zero-SDK treasury addresses & accepted tokens

Tool Wrappers (auto-wired to your exported /s/<token> URL or direct Holosol URL):
  holosol-env solana [--dry-run] <args...>         Run solana-cli with --url "$SOLANA_RPC_URL"
  holosol-env solana-config [--dry-run]            Run solana config set --url "$SOLANA_RPC_URL"
  holosol-env agave [--dry-run] [test-validator|ledger-tool|<args...>]
                                                   Run agave-validator / solana-test-validator / agave-ledger-tool
  holosol-env cast [--dry-run] [chain] <args...>   Run Foundry cast with ETH_RPC_URL for <chain>
  holosol-env forge [--dry-run] [chain] <args...>  Run Foundry forge with ETH_RPC_URL for <chain>
  holosol-env anvil [--dry-run] [chain] <args...>  Run Foundry anvil --fork-url for <chain>

x402 v2 & Discovery:
  holosol-env x402-quote <chain> [method]          Fetch HTTP 402 PAYMENT-REQUIRED v2 quote
  holosol-env x402-rpc <chain> <method> [params]   Run JSON-RPC via /s/<token> or x402 v2 PAYMENT-SIGNATURE
  holosol-env probe [chain]                        Free 0-credit probe (getVersion / eth_chainId)
  holosol-env chains [--format json]               List all 14 Holosol chains
  holosol-env status                               Show active session summary (token masked)

Chains (14): solana, ethereum, base, arbitrum, optimism, polygon, avalanche,
             bnb, monad, sei, xlayer, hyperevm, elysium, robinhood
EOF
}

_holosol_unset_exports() {
  cat <<'EOF'
unset HOLOSOL_BASE_URL HOLOSOL_SESSION_TOKEN HOLOSOL_ACTIVE_CHAIN HOLOSOL_ACTIVE_EVM_CHAIN
unset RPC_URL SOLANA_RPC_URL HOLOSOL_SOLANA_RPC_URL HOLOSOL_SOLANA_WS_URL HOLOSOL_SOLANA_GRPC_URL
unset ETH_RPC_URL FOUNDRY_ETH_RPC_URL ANVIL_FORK_URL
unset HOLOSOL_RPC_SOLANA HOLOSOL_RPC_ETHEREUM HOLOSOL_RPC_BASE HOLOSOL_RPC_ARBITRUM
unset HOLOSOL_RPC_OPTIMISM HOLOSOL_RPC_POLYGON HOLOSOL_RPC_AVALANCHE HOLOSOL_RPC_BNB
unset HOLOSOL_RPC_MONAD HOLOSOL_RPC_SEI HOLOSOL_RPC_XLAYER HOLOSOL_RPC_HYPEREVM
unset HOLOSOL_RPC_ELYSIUM HOLOSOL_RPC_ROBINHOOD
unset ETHEREUM_RPC_URL BASE_RPC_URL ARBITRUM_RPC_URL OPTIMISM_RPC_URL POLYGON_RPC_URL
unset AVALANCHE_RPC_URL BNB_RPC_URL MONAD_RPC_URL SEI_RPC_URL XLAYER_RPC_URL
unset HYPEREVM_RPC_URL ELYSIUM_RPC_URL ROBINHOOD_RPC_URL
EOF
}

_holosol_run_evm_tool() {
  _tool="$1"
  _bin="$2"
  shift 2

  _dry_run=0
  if [ "${1:-}" = "--dry-run" ]; then
    _dry_run=1
    shift
  fi

  _chain=""
  if [ "$#" -gt 0 ]; then
    if _maybe="$(_holosol_canonical_evm_chain "$1" 2>/dev/null)"; then
      _chain="$_maybe"
      shift
    fi
  fi

  if [ -n "$_chain" ]; then
    _url="$(_holosol_evm_url_for_chain "$_chain")"
  elif [ -n "${ETH_RPC_URL:-}" ]; then
    _url="$ETH_RPC_URL"
  elif [ -n "${FOUNDRY_ETH_RPC_URL:-}" ]; then
    _url="$FOUNDRY_ETH_RPC_URL"
  else
    _url="$(_holosol_evm_url_for_chain "base")"
  fi

  if [ "$_tool" = "anvil" ]; then
    _has_fork=0
    for _arg in "$@"; do
      case "$_arg" in
        --fork-url|--fork-url=*|-f|--help|-h|--version|-V)
          _has_fork=1
          break
          ;;
      esac
    done
    if [ "$_dry_run" -eq 1 ]; then
      if [ "$_has_fork" -eq 1 ]; then
        printf 'ANVIL_FORK_URL=%s ETH_RPC_URL=%s %s %s\n' "$_url" "$_url" "$_bin" "$*"
      else
        printf 'ANVIL_FORK_URL=%s ETH_RPC_URL=%s %s --fork-url %s %s\n' "$_url" "$_url" "$_bin" "$_url" "$*"
      fi
      return 0
    fi
    if [ "$_has_fork" -eq 1 ]; then
      ANVIL_FORK_URL="$_url" ETH_RPC_URL="$_url" FOUNDRY_ETH_RPC_URL="$_url" "$_bin" "$@"
    else
      ANVIL_FORK_URL="$_url" ETH_RPC_URL="$_url" FOUNDRY_ETH_RPC_URL="$_url" "$_bin" --fork-url "$_url" "$@"
    fi
    return $?
  fi

  if [ "$_dry_run" -eq 1 ]; then
    printf 'ETH_RPC_URL=%s FOUNDRY_ETH_RPC_URL=%s %s %s\n' "$_url" "$_url" "$_bin" "$*"
    return 0
  fi
  ETH_RPC_URL="$_url" FOUNDRY_ETH_RPC_URL="$_url" "$_bin" "$@"
}

holosol_env_main() {
  _cmd="${1:-help}"
  if [ "$#" -gt 0 ]; then
    shift
  fi

  case "$_cmd" in
    help|-h|--help)
      _holosol_print_help
      return 0
      ;;
    claim|env|use|foundry-toml|x402-quote|x402-rpc|probe|chains|deposit-info)
      _claim_bin="$(_holosol_claim_bin)" || return 1
      node "$_claim_bin" "$_cmd" "$@"
      return $?
      ;;
    switch)
      if [ "$#" -lt 1 ]; then
        echo "[holosol-env] usage: eval \"\$(holosol-env switch <chain>)\"" >&2
        return 1
      fi
      if [ -z "${HOLOSOL_SESSION_TOKEN:-}" ]; then
        echo "[holosol-env] error: HOLOSOL_SESSION_TOKEN is not set. Run: eval \"\$(holosol-env claim <chain> <txHash>)\"" >&2
        return 1
      fi
      _claim_bin="$(_holosol_claim_bin)" || return 1
      node "$_claim_bin" env "$HOLOSOL_SESSION_TOKEN" --chain "$1" --base-url "${HOLOSOL_BASE_URL:-https://holosol.xyz}"
      return $?
      ;;
    unset)
      _holosol_unset_exports
      return 0
      ;;
    status)
      _sol_url="$(_holosol_solana_url)"
      _evm_url="${ETH_RPC_URL:-$(_holosol_evm_url_for_chain "${HOLOSOL_ACTIVE_EVM_CHAIN:-base}")}"
      printf 'HOLOSOL_BASE_URL=%s\n' "${HOLOSOL_BASE_URL:-https://holosol.xyz}"
      if [ -n "${HOLOSOL_SESSION_TOKEN:-}" ]; then
        printf 'HOLOSOL_SESSION_TOKEN=%s (active, 14 chains)\n' "$(_holosol_mask_url "$HOLOSOL_SESSION_TOKEN")"
      else
        printf 'HOLOSOL_SESSION_TOKEN=(none, using direct x402 v2 / 5-call trial URLs)\n'
      fi
      printf 'HOLOSOL_ACTIVE_CHAIN=%s\n' "${HOLOSOL_ACTIVE_CHAIN:-solana}"
      printf 'SOLANA_RPC_URL=%s\n' "$(_holosol_mask_url "$_sol_url")"
      printf 'ETH_RPC_URL=%s\n' "$(_holosol_mask_url "$_evm_url")"
      return 0
      ;;
    solana)
      _dry_run=0
      if [ "${1:-}" = "--dry-run" ]; then
        _dry_run=1
        shift
      fi
      _sol_url="$(_holosol_solana_url)"
      _sol_bin="${HOLOSOL_SOLANA_BIN:-solana}"
      if [ "$_dry_run" -eq 1 ]; then
        printf '%s --url %s %s\n' "$_sol_bin" "$_sol_url" "$*"
        return 0
      fi
      "$_sol_bin" --url "$_sol_url" "$@"
      return $?
      ;;
    solana-config)
      _dry_run=0
      if [ "${1:-}" = "--dry-run" ]; then
        _dry_run=1
        shift
      fi
      _sol_url="$(_holosol_solana_url)"
      _ws_url="${HOLOSOL_SOLANA_WS_URL:-wss://rpc.holosol.xyz/ws}"
      _sol_bin="${HOLOSOL_SOLANA_BIN:-solana}"
      if [ "$_dry_run" -eq 1 ]; then
        printf '%s config set --url %s --ws %s\n' "$_sol_bin" "$_sol_url" "$_ws_url"
        return 0
      fi
      "$_sol_bin" config set --url "$_sol_url" --ws "$_ws_url"
      return $?
      ;;
    agave)
      _dry_run=0
      if [ "${1:-}" = "--dry-run" ]; then
        _dry_run=1
        shift
      fi
      _sol_url="$(_holosol_solana_url)"
      case "${1:-}" in
        test-validator|solana-test-validator)
          shift
          _bin="${HOLOSOL_TEST_VALIDATOR_BIN:-solana-test-validator}"
          if [ "$_dry_run" -eq 1 ]; then
            printf '%s --url %s %s\n' "$_bin" "$_sol_url" "$*"
            return 0
          fi
          "$_bin" --url "$_sol_url" "$@"
          return $?
          ;;
        ledger-tool|agave-ledger-tool)
          shift
          _bin="${HOLOSOL_AGAVE_LEDGER_BIN:-agave-ledger-tool}"
          if [ "$_dry_run" -eq 1 ]; then
            printf 'SOLANA_RPC_URL=%s %s %s\n' "$_sol_url" "$_bin" "$*"
            return 0
          fi
          SOLANA_RPC_URL="$_sol_url" "$_bin" "$@"
          return $?
          ;;
        *)
          _bin="${HOLOSOL_AGAVE_BIN:-agave-validator}"
          if [ "$_dry_run" -eq 1 ]; then
            printf 'SOLANA_RPC_URL=%s %s --url %s %s\n' "$_sol_url" "$_bin" "$_sol_url" "$*"
            return 0
          fi
          SOLANA_RPC_URL="$_sol_url" "$_bin" --url "$_sol_url" "$@"
          return $?
          ;;
      esac
      ;;
    cast)
      _holosol_run_evm_tool "cast" "${HOLOSOL_CAST_BIN:-cast}" "$@"
      return $?
      ;;
    forge)
      _holosol_run_evm_tool "forge" "${HOLOSOL_FORGE_BIN:-forge}" "$@"
      return $?
      ;;
    anvil)
      _holosol_run_evm_tool "anvil" "${HOLOSOL_ANVIL_BIN:-anvil}" "$@"
      return $?
      ;;
    *)
      echo "[holosol-env] unknown command: $_cmd (run 'holosol-env help')" >&2
      return 1
      ;;
  esac
}

_holosol_is_sourced() {
  if [ -n "${ZSH_EVAL_CONTEXT:-}" ]; then
    case "$ZSH_EVAL_CONTEXT" in
      *:file*) return 0 ;;
      *) return 1 ;;
    esac
  elif [ -n "${BASH_VERSION:-}" ]; then
    eval '[ "${BASH_SOURCE[0]:-$0}" != "$0" ]'
    return $?
  else
    (return 0 2>/dev/null)
    return $?
  fi
}

if ! _holosol_is_sourced; then
  holosol_env_main "$@"
  exit $?
fi

# When sourced: expose POSIX-safe holosol_env and dash-named holosol-env (bash/zsh)
holosol_env() {
  holosol_env_main "$@"
}
if [ -n "${ZSH_VERSION:-}" ]; then
  eval 'holosol-env() { holosol_env_main "$@"; }'
elif [ -n "${BASH_VERSION:-}" ] && [ -z "${POSIXLY_CORRECT:-}" ]; then
  case ":${SHELLOPTS:-}:" in
    *:posix:*) ;;
    *) eval 'holosol-env() { holosol_env_main "$@"; }' 2>/dev/null || true ;;
  esac
fi
