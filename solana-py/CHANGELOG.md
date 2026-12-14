# Changelog

## 0.2.0 (2026-12-14)

- Default Solana RPC (`HOLOSOL_RPC_URL` and `get_rpc_url("solana")`) is now `https://rpc.holosol.xyz`, overridable via `SOLANA_RPC_URL` or `HOLOSOL_API_KEY` (`https://holosol.xyz/s/<key>`).
- Added `HOLOSOL_FALLBACK_SOLANA_RPC_URL` (`https://api.mainnet-beta.solana.com`), `HOLOSOL_TRIAL_KEY_URL` (`https://holosol.xyz/api/trial-key`), `HOLOSOL_AI_API_BASE` (`https://aichat.fyi/v1`), `get_holosol_api_key`, `resolve_solana_rpc_url`, and lazy `claim_trial_key`.
- Added lazy 402-only starter trial-key bootstrap (never triggered on install or import) with automatic fallback to `https://api.mainnet-beta.solana.com` when HTTP `402` persists and no `pay_handler` or session token is configured.

## 0.1.0

- Initial release with 10k `getMultipleAccounts`, x402 v2 payment negotiation, and Zero-SDK `/x402/claim`.
