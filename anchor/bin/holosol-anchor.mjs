#!/usr/bin/env node
/**
 * Zero-dependency CLI helper for configuring `Anchor.toml` with Holosol SuperRPC
 * Zero-SDK `/s/<token>` plain session URLs or x402 v2 endpoints across all 14 chains.
 */

import fs from "node:fs";
import path from "node:path";
import {
  HOLOSOL_CHAINS,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_TREASURY,
  HOLOSOL_UPSTREAM_URL,
  claimHolosolSession,
  generateAnchorTomlSnippet,
  getHolosolRpcUrl,
  parseAnchorToml,
  redactSecrets,
  writeAnchorTomlProvider,
} from "../src/index.mjs";

function parseArgs(argv) {
  const cmd = argv[0] && !argv[0].startsWith("-") ? argv[0] : "help";
  const args = {};
  const rest = cmd === argv[0] ? argv.slice(1) : argv;
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (!token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    if (eq !== -1) {
      args[token.slice(2, eq)] = token.slice(eq + 1);
    } else {
      const key = token.slice(2);
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return { cmd, args };
}

function printHelp() {
  console.log(`holosol-anchor: Anchor.toml helper for Holosol SuperRPC (Zero-SDK /s/<token> & x402 v2)

Commands:
  chains
      List all 14 supported Holosol chains and /x402/claim treasury deposit addresses.

  patch-toml [--file Anchor.toml] (--token <tok> | --url <url> | --mode x402|proxy) [--wallet ~/.config/solana/id.json]
      Idempotently update [provider].cluster (and optional wallet) in Anchor.toml.

  snippet (--token <tok> | --url <url> | --mode x402|proxy) [--wallet ~/.config/solana/id.json] [--evm]
      Print copy-pasteable Anchor.toml + env vars (with optional 13 EVM companion URLs).

  inspect [--file Anchor.toml]
      Inspect an Anchor.toml [provider] block (with session tokens redacted).

  claim --chain <solana|base|ethereum|...> --tx <txSigOrHash> [--write-toml Anchor.toml] [--wallet <path>] [--base-url https://holosol.xyz]
      Call POST /x402/claim to mint a universal /s/<token> URL across all 14 chains,
      and optionally patch Anchor.toml in place.
`);
}

async function main() {
  const { cmd, args } = parseArgs(process.argv.slice(2));

  if (cmd === "help" || args.help) {
    printHelp();
    return;
  }

  if (cmd === "chains") {
    const out = {
      upstream: HOLOSOL_UPSTREAM_URL,
      treasury: HOLOSOL_TREASURY,
      count: HOLOSOL_CHAIN_SLUGS.length,
      chains: HOLOSOL_CHAIN_SLUGS.map((slug) => ({
        slug,
        family: HOLOSOL_CHAINS[slug].family,
        caip2: HOLOSOL_CHAINS[slug].caip2,
        rpcUrl: getHolosolRpcUrl(slug),
      })),
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "inspect") {
    const file = path.resolve(String(args.file || "Anchor.toml"));
    if (!fs.existsSync(file)) {
      console.error(`File not found: ${file}`);
      process.exitCode = 1;
      return;
    }
    const parsed = parseAnchorToml(fs.readFileSync(file, "utf8"));
    console.log(
      JSON.stringify(
        {
          file,
          provider: {
            cluster: parsed.provider.cluster ? redactSecrets(parsed.provider.cluster) : null,
            wallet: parsed.provider.wallet,
            isHolosolSessionUrl: parsed.provider.isHolosolSessionUrl,
            isHolosolX402Url: parsed.provider.isHolosolX402Url,
            isLocalProxyUrl: parsed.provider.isLocalProxyUrl,
          },
          sections: Object.keys(parsed.sections).filter((s) => s !== "__root__"),
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "patch-toml") {
    const file = String(args.file || "Anchor.toml");
    const result = writeAnchorTomlProvider(file, {
      sessionToken: typeof args.token === "string" ? args.token : undefined,
      sessionUrl: typeof args.url === "string" ? args.url : undefined,
      mode: typeof args.mode === "string" ? args.mode : "auto",
      wallet: typeof args.wallet === "string" ? args.wallet : undefined,
      baseUrl: typeof args["base-url"] === "string" ? args["base-url"] : HOLOSOL_UPSTREAM_URL,
    });
    console.log(
      JSON.stringify(
        {
          filePath: result.filePath,
          cluster: redactSecrets(result.cluster),
          wallet: result.wallet,
          createdSection: result.createdSection,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "snippet") {
    const snip = generateAnchorTomlSnippet({
      sessionToken: typeof args.token === "string" ? args.token : undefined,
      sessionUrl: typeof args.url === "string" ? args.url : undefined,
      mode: typeof args.mode === "string" ? args.mode : "auto",
      wallet: typeof args.wallet === "string" ? args.wallet : "~/.config/solana/id.json",
      includeEvmEnv: Boolean(args.evm),
      baseUrl: typeof args["base-url"] === "string" ? args["base-url"] : HOLOSOL_UPSTREAM_URL,
    });
    console.log(`# Anchor.toml (${snip.mode})\n${snip.toml}\n\n# Environment\n${snip.env}`);
    return;
  }

  if (cmd === "claim") {
    const chain = String(args.chain || "solana");
    const tx = typeof args.tx === "string" ? args.tx : typeof args.txSig === "string" ? args.txSig : args.txHash;
    if (!tx || typeof tx !== "string") {
      console.error("Missing required --tx <solanaTxSigOrEvmTxHash>");
      process.exitCode = 1;
      return;
    }
    const baseUrl = typeof args["base-url"] === "string" ? args["base-url"] : HOLOSOL_UPSTREAM_URL;
    const claim = await claimHolosolSession({ chain, txSig: tx, baseUrl });
    let patched = null;
    if (args["write-toml"]) {
      const tomlPath = typeof args["write-toml"] === "string" ? args["write-toml"] : "Anchor.toml";
      patched = writeAnchorTomlProvider(tomlPath, {
        sessionUrl: claim.solanaUrl,
        wallet: typeof args.wallet === "string" ? args.wallet : undefined,
      });
    }
    console.log(
      JSON.stringify(
        {
          chain: claim.chain,
          credits: claim.credits,
          solanaUrl: claim.solanaUrl,
          chainUrl: claim.chainUrl,
          evmChainsCount: Object.keys(claim.evmSessionUrls).length,
          patchedToml: patched ? patched.filePath : null,
        },
        null,
        2
      )
    );
    return;
  }

  console.error(`Unknown command '${cmd}'. Run with --help for usage.`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(redactSecrets(err?.message ?? String(err)));
  process.exitCode = 1;
});
