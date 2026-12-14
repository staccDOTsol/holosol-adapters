# Changelog

## 0.1.1 (2026-12-14)

- Backwards-compatible `0.1.x` patch release: default Solana RPC (`HOLOSOL_SOLANA_RPC_URL` and `get_holosol_rpc_url("solana")`) is now `https://rpc.holosol.xyz`, overridable via `SOLANA_RPC_URL` or `HOLOSOL_API_KEY` (`https://holosol.xyz/s/<key>`).
- Added `HOLOSOL_API_KEY` env auto-detection in `HolosolHTTPProvider`, `HOLOSOL_AI_API_BASE` (`https://aichat.fyi/v1`), `HOLOSOL_TRIAL_KEY_URL` (`https://holosol.xyz/api/trial-key`), and lazy `claim_trial_key`.
- Added lazy 402-only starter trial-key bootstrap (never triggered on install or import) plus process-level sticky public-RPC fallback latch (`15m` TTL) so Call 2 and Call 3 after trial failure/exhaustion route directly to `https://api.mainnet-beta.solana.com` with `0` extra `402` round trips.

## 0.1.0

- Initial release with 13 EVM chains, 500k `eth_getLogs` auto-chunking, x402 v2 payment negotiation, and Zero-SDK `/x402/claim`.
