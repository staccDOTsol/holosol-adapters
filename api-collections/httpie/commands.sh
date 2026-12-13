#!/usr/bin/env bash
# HTTPie CLI commands for Holosol SuperRPC (14 chains, x402 v2, Zero-SDK /x402/claim -> /s/:token, MCP, /api/funnel)
# and FTL Atomic Composer (/api/composer/*).
# Generated from spec/endpoints.mjs. Safe by default: run with --list or a specific function name.
set -euo pipefail

BASE_URL="${BASE_URL:-https://holosol.xyz}"
FTL_BASE_URL="${FTL_BASE_URL:-https://ftl.holosol.xyz}"
SESSION_TOKEN="${SESSION_TOKEN:-hs_replace_with_claimed_token}"
PAYMENT_SIGNATURE="${PAYMENT_SIGNATURE:-replace_with_base64_x402_v2_payment_signature}"
EVM_CHAIN="${EVM_CHAIN:-base}"
SOLANA_TX_SIG="${SOLANA_TX_SIG:-5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW}"
EVM_TX_HASH="${EVM_TX_HASH:-0x0000000000000000000000000000000000000000000000000000000000000000}"
SOLANA_PAYER="${SOLANA_PAYER:-EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv}"
SOLANA_PROGRAM_ID="${SOLANA_PROGRAM_ID:-whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc}"
IDL_INSTRUCTION="${IDL_INSTRUCTION:-swap}"
LP_ZAP_PROGRAM_ID="${LP_ZAP_PROGRAM_ID:-ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ}"
USDC_MINT="${USDC_MINT:-EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v}"
SOL_MINT="${SOL_MINT:-So11111111111111111111111111111111111111112}"
SIGNED_TX_BASE64="${SIGNED_TX_BASE64:-replace_with_signed_base64_v0_transaction}"

# ============================================================================
# 01. Discovery & Telemetry
# ============================================================================

cmd_discovery_x402() {
  # Get x402 v2 Manifest
  http GET "${BASE_URL}/.well-known/x402.json" "Accept:application/json"
}

cmd_discovery_mcp() {
  # Get MCP Manifest
  http GET "${BASE_URL}/.well-known/mcp.json" "Accept:application/json"
}

cmd_discovery_agent_card() {
  # Get A2A Agent Card
  http GET "${BASE_URL}/.well-known/agent-card.json" "Accept:application/json"
}

cmd_discovery_openapi() {
  # Get OpenAPI 3.1 Spec
  http GET "${BASE_URL}/openapi.json" "Accept:application/json"
}

cmd_discovery_llms() {
  # Get llms.txt Guide
  http GET "${BASE_URL}/llms.txt" "Accept:text/plain"
}

cmd_telemetry_pricing() {
  # Get Real-Time Dynamic Pricing
  http GET "${BASE_URL}/x402/pricing" "Accept:application/json"
}

cmd_telemetry_fleet_stats() {
  # Get Fleet Stats
  http GET "${BASE_URL}/api/fleet-stats" "Accept:application/json"
}

cmd_telemetry_funnel() {
  # Get Conversion Funnel (/api/funnel)
  http GET "${BASE_URL}/api/funnel" "Accept:application/json"
}

cmd_telemetry_health() {
  # Get Gateway Health
  http GET "${BASE_URL}/health" "Accept:application/json"
}

cmd_telemetry_snapshots() {
  # Get Latest 10G Snapshot Manifest
  http GET "${BASE_URL}/snapshots/latest.json" "Accept:application/json"
}

# ============================================================================
# 02. Zero-SDK Plain URLs (/x402/claim & /s/:token)
# ============================================================================

cmd_claim_schema() {
  # Get Claim Treasuries & Schema (GET /x402/claim)
  http GET "${BASE_URL}/x402/claim" "Accept:application/json"
}

cmd_claim_solana() {
  # Claim Solana Deposit (POST /x402/claim)
  printf '%s' "{\"chain\":\"solana\",\"txSig\":\"${SOLANA_TX_SIG}\"}" | http POST "${BASE_URL}/x402/claim" "Content-Type:application/json" "Accept:application/json"
}

cmd_claim_evm() {
  # Claim EVM Deposit / Top-Up (POST /x402/claim)
  printf '%s' "{\"chain\":\"${EVM_CHAIN}\",\"txHash\":\"${EVM_TX_HASH}\",\"topUpToken\":\"${SESSION_TOKEN}\"}" | http POST "${BASE_URL}/x402/claim" "Content-Type:application/json" "Accept:application/json"
}

cmd_session_solana_rpc() {
  # Solana RPC via Plain Session URL (/s/:token)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getSlot\",\"params\":[]}" | http POST "${BASE_URL}/s/${SESSION_TOKEN}" "Content-Type:application/json" "Accept:application/json"
}

cmd_session_evm_rpc() {
  # EVM RPC via Plain Session URL (/s/:token/evm/:chain)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_blockNumber\",\"params\":[]}" | http POST "${BASE_URL}/s/${SESSION_TOKEN}/evm/${EVM_CHAIN}" "Content-Type:application/json" "Accept:application/json"
}

# ============================================================================
# 03. Solana Mainnet RPC (x402 v2 & 100x+ Limits)
# ============================================================================

cmd_solana_free_getversion() {
  # Solana Free Probe (getVersion)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getVersion\"}" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json"
}

cmd_solana_free_gethealth() {
  # Solana Free Probe (getHealth)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getHealth\"}" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json"
}

cmd_solana_x402_challenge() {
  # Solana x402 v2 Challenge (Force 402)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getSlot\",\"params\":[]}" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json" "X-Holosol-Force-402:1"
}

cmd_solana_x402_paid() {
  # Solana x402 v2 Paid Call (PAYMENT-SIGNATURE)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getSlot\",\"params\":[]}" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json" "PAYMENT-SIGNATURE:${PAYMENT_SIGNATURE}"
}

cmd_solana_uncapped_gma() {
  # Solana 100x Uncapped getMultipleAccounts
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getMultipleAccounts\",\"params\":[[\"${USDC_MINT}\",\"${SOL_MINT}\",\"${LP_ZAP_PROGRAM_ID}\"],{\"encoding\":\"base64\"}]}" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json"
}

cmd_solana_uncapped_gsfa() {
  # Solana 100x Uncapped getSignaturesForAddress
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getSignaturesForAddress\",\"params\":[\"${LP_ZAP_PROGRAM_ID}\",{\"limit\":1000}]}" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json"
}

cmd_solana_uncapped_batch() {
  # Solana 100x Uncapped JSON-RPC Batch (up to 500)
  printf '%s' "[{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getHealth\"},{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"getVersion\"}]" | http POST "${BASE_URL}/rpc" "Content-Type:application/json" "Accept:application/json"
}

# ============================================================================
# 04. All 13 EVM Chains RPC (/evm/:chain)
# ============================================================================

cmd_evm_base_chainid() {
  # Base (base / 0x2105) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/base" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_ethereum_chainid() {
  # Ethereum (ethereum / 0x1) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/ethereum" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_arbitrum_chainid() {
  # Arbitrum One (arbitrum / 0xa4b1) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/arbitrum" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_optimism_chainid() {
  # OP Mainnet (optimism / 0xa) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/optimism" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_polygon_chainid() {
  # Polygon PoS (polygon / 0x89) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/polygon" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_avalanche_chainid() {
  # Avalanche C-Chain (avalanche / 0xa86a) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/avalanche" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_bnb_chainid() {
  # BNB Chain (bnb / 0x38) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/bnb" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_monad_chainid() {
  # Monad (monad / 0x8f) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/monad" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_sei_chainid() {
  # Sei EVM (sei / 0x531) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/sei" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_xlayer_chainid() {
  # X Layer (xlayer / 0xc4) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/xlayer" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_hyperevm_chainid() {
  # HyperEVM (hyperevm / 0x3e7) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/hyperevm" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_elysium_chainid() {
  # Elysium (elysium / 0x1863d) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/elysium" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_robinhood_chainid() {
  # Robinhood Chain (robinhood / 0x1237) eth_chainId
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}" | http POST "${BASE_URL}/evm/robinhood" "Content-Type:application/json" "Accept:application/json"
}

cmd_evm_x402_challenge() {
  # EVM x402 v2 Challenge (Force 402)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_blockNumber\",\"params\":[]}" | http POST "${BASE_URL}/evm/${EVM_CHAIN}" "Content-Type:application/json" "Accept:application/json" "X-Holosol-Force-402:1"
}

cmd_evm_x402_paid() {
  # EVM x402 v2 Paid Call (PAYMENT-SIGNATURE)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_blockNumber\",\"params\":[]}" | http POST "${BASE_URL}/evm/${EVM_CHAIN}" "Content-Type:application/json" "Accept:application/json" "PAYMENT-SIGNATURE:${PAYMENT_SIGNATURE}"
}

cmd_evm_uncapped_getlogs() {
  # EVM 100x Uncapped eth_getLogs (500k Range Auto-Split)
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_getLogs\",\"params\":[{\"fromBlock\":\"0x186a000\",\"toBlock\":\"0x18e4120\",\"address\":\"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\"}]}" | http POST "${BASE_URL}/evm/base" "Content-Type:application/json" "Accept:application/json"
}

# ============================================================================
# 05. Official MCP Server (/mcp · xyz.holosol/superrpc)
# ============================================================================

cmd_mcp_get_manifest() {
  # MCP Discovery Metadata (GET /mcp)
  http GET "${BASE_URL}/mcp" "Accept:application/json"
}

cmd_mcp_initialize() {
  # MCP initialize
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-03-26\",\"capabilities\":{},\"clientInfo\":{\"name\":\"holosol-api-collections\",\"version\":\"2.0.0\"}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_tools_list() {
  # MCP tools/list
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\",\"params\":{}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_chains() {
  # MCP Tool: holosol_chains
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_chains\",\"arguments\":{}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_quote() {
  # MCP Tool: holosol_quote
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_quote\",\"arguments\":{\"method\":\"getMultipleAccounts\",\"params\":[[\"${USDC_MINT}\",\"${SOL_MINT}\"]]}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_funnel() {
  # MCP Tool: holosol_funnel
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_funnel\",\"arguments\":{}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_rpc() {
  # MCP Tool: holosol_rpc_call
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":6,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_rpc_call\",\"arguments\":{\"chain\":\"base\",\"method\":\"eth_chainId\",\"params\":[]}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_pricing() {
  # MCP Tool: holosol_pricing
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":7,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_pricing\",\"arguments\":{}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_fleet_stats() {
  # MCP Tool: holosol_fleet_stats
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":8,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_fleet_stats\",\"arguments\":{}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

cmd_mcp_call_claim_session() {
  # MCP Tool: holosol_claim_session
  printf '%s' "{\"jsonrpc\":\"2.0\",\"id\":9,\"method\":\"tools/call\",\"params\":{\"name\":\"holosol_claim_session\",\"arguments\":{\"chain\":\"solana\",\"txSig\":\"${SOLANA_TX_SIG}\"}}}" | http POST "${BASE_URL}/mcp" "Content-Type:application/json" "Accept:application/json"
}

# ============================================================================
# 06. FTL Atomic Composer (/api/composer/* & Firehose)
# ============================================================================

cmd_ftl_composer_health() {
  # FTL Composer Health (GET /api/composer/health)
  http GET "${FTL_BASE_URL}/api/composer/health" "Accept:application/json"
}

cmd_ftl_composer_idl() {
  # FTL Fetch Program IDL (GET /api/composer/idl/:program)
  http GET "${FTL_BASE_URL}/api/composer/idl/${SOLANA_PROGRAM_ID}" "Accept:application/json"
}

cmd_ftl_composer_idl_requirements() {
  # FTL Instruction Account Requirements (GET /api/composer/idl/:program/requirements/:ix)
  http GET "${FTL_BASE_URL}/api/composer/idl/${SOLANA_PROGRAM_ID}/requirements/${IDL_INSTRUCTION}" "Accept:application/json"
}

cmd_ftl_composer_recipes() {
  # FTL Program PDA Recipes (GET /api/composer/recipes/:program)
  http GET "${FTL_BASE_URL}/api/composer/recipes/${SOLANA_PROGRAM_ID}" "Accept:application/json"
}

cmd_ftl_composer_learn() {
  # FTL Greedy On-Chain Researcher (POST /api/composer/learn/:program)
  printf '%s' "{\"limit\":10}" | http POST "${FTL_BASE_URL}/api/composer/learn/${SOLANA_PROGRAM_ID}" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_research() {
  # FTL Greedy Research by Body (POST /api/composer/research)
  printf '%s' "{\"programId\":\"${SOLANA_PROGRAM_ID}\",\"limit\":10}" | http POST "${FTL_BASE_URL}/api/composer/research" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_intent() {
  # FTL Optimistic Intent Planner (POST /api/composer/intent)
  printf '%s' "{\"intent\":\"swap 0.01 SOL to ${USDC_MINT}\",\"payer\":\"${SOLANA_PAYER}\",\"maxPlans\":3}" | http POST "${FTL_BASE_URL}/api/composer/intent" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_yolo() {
  # FTL Multi-Attempt Build+Simulate Loop (POST /api/composer/yolo)
  printf '%s' "{\"intent\":\"swap 0.01 SOL to ${USDC_MINT}\",\"payer\":\"${SOLANA_PAYER}\",\"maxPlans\":3}" | http POST "${FTL_BASE_URL}/api/composer/yolo" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_tx_build() {
  # FTL Build Single Instruction (POST /api/composer/tx/build)
  printf '%s' "{\"payer\":\"${SOLANA_PAYER}\",\"programId\":\"native\",\"instruction\":\"memo\",\"args\":{\"message\":\"holosol-ftl-composer-v4\"},\"options\":{\"simulate\":true,\"computeUnitLimit\":400000}}" | http POST "${FTL_BASE_URL}/api/composer/tx/build" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_diagnose() {
  # FTL Build & Diagnose Instruction (POST /api/composer/diagnose)
  printf '%s' "{\"payer\":\"${SOLANA_PAYER}\",\"programId\":\"native\",\"instruction\":\"memo\",\"args\":{\"message\":\"holosol-ftl-diagnose\"},\"options\":{\"simulate\":true}}" | http POST "${FTL_BASE_URL}/api/composer/diagnose" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_tx_batch() {
  # FTL Atomic Batch Compose via lp-zap v4 (POST /api/composer/tx/batch)
  printf '%s' "{\"payer\":\"${SOLANA_PAYER}\",\"instructions\":[{\"programId\":\"native\",\"instruction\":\"memo\",\"args\":{\"message\":\"holosol-lp-zap-v4-step-1\"}}],\"compose\":{},\"options\":{\"simulate\":true}}" | http POST "${FTL_BASE_URL}/api/composer/tx/batch" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_composer_send() {
  # FTL Broadcast Signed Transaction (POST /api/composer/send)
  printf '%s' "{\"transaction\":\"${SIGNED_TX_BASE64}\"}" | http POST "${FTL_BASE_URL}/api/composer/send" "Content-Type:application/json" "Accept:application/json"
}

cmd_ftl_status() {
  # FTL Firehose Status (GET /api/status)
  http GET "${FTL_BASE_URL}/api/status" "Accept:application/json"
}

cmd_ftl_venues_solana() {
  # FTL 37 Indexed Solana LP Venues (GET /api/venues/solana)
  http GET "${FTL_BASE_URL}/api/venues/solana" "Accept:application/json"
}

cmd_ftl_feed() {
  # FTL Live Solana LP Feed (GET /api/feed)
  http GET "${FTL_BASE_URL}/api/feed?chain=solana&limit=20" "Accept:application/json"
}

cmd_ftl_leaderboard() {
  # FTL Solana LP Wallet Leaderboard (GET /api/leaderboard/wallets)
  http GET "${FTL_BASE_URL}/api/leaderboard/wallets?chain=solana" "Accept:application/json"
}

list_commands() {
  cat <<'EOF'
cmd_discovery_x402
cmd_discovery_mcp
cmd_discovery_agent_card
cmd_discovery_openapi
cmd_discovery_llms
cmd_telemetry_pricing
cmd_telemetry_fleet_stats
cmd_telemetry_funnel
cmd_telemetry_health
cmd_telemetry_snapshots
cmd_claim_schema
cmd_claim_solana
cmd_claim_evm
cmd_session_solana_rpc
cmd_session_evm_rpc
cmd_solana_free_getversion
cmd_solana_free_gethealth
cmd_solana_x402_challenge
cmd_solana_x402_paid
cmd_solana_uncapped_gma
cmd_solana_uncapped_gsfa
cmd_solana_uncapped_batch
cmd_evm_base_chainid
cmd_evm_ethereum_chainid
cmd_evm_arbitrum_chainid
cmd_evm_optimism_chainid
cmd_evm_polygon_chainid
cmd_evm_avalanche_chainid
cmd_evm_bnb_chainid
cmd_evm_monad_chainid
cmd_evm_sei_chainid
cmd_evm_xlayer_chainid
cmd_evm_hyperevm_chainid
cmd_evm_elysium_chainid
cmd_evm_robinhood_chainid
cmd_evm_x402_challenge
cmd_evm_x402_paid
cmd_evm_uncapped_getlogs
cmd_mcp_get_manifest
cmd_mcp_initialize
cmd_mcp_tools_list
cmd_mcp_call_chains
cmd_mcp_call_quote
cmd_mcp_call_funnel
cmd_mcp_call_rpc
cmd_mcp_call_pricing
cmd_mcp_call_fleet_stats
cmd_mcp_call_claim_session
cmd_ftl_composer_health
cmd_ftl_composer_idl
cmd_ftl_composer_idl_requirements
cmd_ftl_composer_recipes
cmd_ftl_composer_learn
cmd_ftl_composer_research
cmd_ftl_composer_intent
cmd_ftl_composer_yolo
cmd_ftl_composer_tx_build
cmd_ftl_composer_diagnose
cmd_ftl_composer_tx_batch
cmd_ftl_composer_send
cmd_ftl_status
cmd_ftl_venues_solana
cmd_ftl_feed
cmd_ftl_leaderboard
EOF
}

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  case "${1:-help}" in
    --list|list) list_commands ;;
    cmd_*) "$@" ;;
    *)
      echo "Usage: $0 [--list | <cmd_name>]"
      echo "Example: $0 cmd_telemetry_funnel"
      echo "Example: $0 cmd_evm_base_chainid"
      echo "Example: $0 cmd_ftl_composer_health"
      ;;
  esac
fi
