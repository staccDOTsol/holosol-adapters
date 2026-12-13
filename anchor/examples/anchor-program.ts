/**
 * Example: Using `@holosol/anchor-adapter` with `@coral-xyz/anchor` and `@solana/web3.js`.
 *
 * Pattern A: Zero-SDK `/s/<token>` plain session URL (works with unmodified Anchor CLI + TS)
 * Pattern B: Automatic x402 v2 per-call payment (0 SOL gas via PayAI/Kobaru/Ultravioleta)
 * Pattern C: Multi-chain Solana + EVM keeper sharing one Holosol session across all 14 chains
 */

import * as anchor from "@coral-xyz/anchor";
import { Connection } from "@solana/web3.js";
import {
  claimAndCreateHolosolAnchorProvider,
  createHolosolAnchorProvider,
  createHolosolAnchorProviderFromToml,
  patchAnchorTomlProvider,
} from "../src/index.mjs";

// Pattern A: Zero-SDK `/s/<token>` straight from `Anchor.toml`
export function setupFromAnchorToml() {
  const provider = createHolosolAnchorProviderFromToml("./Anchor.toml", {
    ConnectionClass: Connection,
    AnchorProviderClass: anchor.AnchorProvider,
    commitment: "confirmed",
  });
  anchor.setProvider(provider);
  return provider;
}

// Pattern B: Direct x402 v2 auto-paying AnchorProvider (reuses Anchor wallet payer or dedicated keypair)
export function setupWithX402V2(wallet: anchor.Wallet) {
  const provider = createHolosolAnchorProvider({
    ConnectionClass: Connection,
    AnchorProviderClass: anchor.AnchorProvider,
    wallet,
    facilitator: "payai",
    asset: "usdc",
    maxPaymentUsd: 0.05,
    onQuote: (quote) => {
      console.log(`x402 quote: $${quote.amountUsd} ${quote.symbol} via ${quote.facilitator}`);
    },
  });
  anchor.setProvider(provider);
  return provider;
}

// Pattern C: Claim `/x402/claim` from any of the 14 chains, patch `Anchor.toml`, and query Base + Solana
export async function claimAndRunCrossChain(txHashOnBase: string) {
  const { provider, claim } = await claimAndCreateHolosolAnchorProvider({
    chain: "base",
    txHash: txHashOnBase,
    writeAnchorTomlPath: "./Anchor.toml",
    tomlWallet: "~/.config/solana/id.json",
    ConnectionClass: Connection,
    AnchorProviderClass: anchor.AnchorProvider,
  });

  // Same single session token powers Solana Anchor + all 13 EVM chains:
  const baseClient = provider.holosol.createEvmRpcClient("base");
  const baseChainId = await baseClient.request("eth_chainId");
  const solSlot = await provider.connection.getSlot();

  return {
    credits: claim.credits,
    solSlot,
    baseChainId,
    patchedPreview: patchAnchorTomlProvider("[provider]\ncluster = \"mainnet\"\n", {
      sessionUrl: claim.solanaUrl,
    }).cluster,
  };
}
