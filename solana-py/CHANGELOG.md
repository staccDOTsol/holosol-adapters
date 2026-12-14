# Changelog

## 0.1.1 (2026-12-14)

- Backwards-compatible `0.1.x` patch release: default Solana RPC (`HOLOSOL_RPC_URL` and `get_rpc_url("solana")`) is now `https://rpc.holosol.xyz`, overridable via `SOLANA_RPC_URL` or `HOLOSOL_API_KEY` (`https://holosol.xyz/s/<key>`).
- Added `HOLOSOL_FALLBACK_SOLANA_RPC_URL` (`https://api.mainnet-beta.solana.com`), `HOLOSOL_TRIAL_KEY_URL` (`https://holosol.xyz/api/trial-key`), `HOLOSOL_AI_API_BASE` (`https://aichat.fyi/v1`), `get_holosol_api_key`, `resolve_solana_rpc_url`, and lazy `claim_trial_key`.
- Added lazy 402-only starter trial-key bootstrap (never triggered on install or import) plus process-level sticky public-RPC fallback latch (`15m` TTL) so Call 2 and Call 3 after trial failure/exhaustion route directly to `https://api.mainnet-beta.solana.com` with `0` extra `402` round trips.

## 0.1.0

- Initial release with 10k `getMultipleAccounts`, x402 v2 payment negotiation, and Zero-SDK `/x402/claim`.
