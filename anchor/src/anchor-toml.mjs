/**
 * `Anchor.toml` Zero-SDK `/s/<token>` and x402 v2 helper for Solana programs.
 * Parses, patches, writes, and resolves `[provider]` cluster/wallet settings without
 * external TOML dependencies while preserving comments and other sections verbatim.
 */

import fs from "node:fs";
import path from "node:path";
import {
  HOLOSOL_RPC_URL,
  HOLOSOL_UPSTREAM_URL,
  buildAllSessionUrls,
  buildHolosolSessionUrl,
  parseHolosolSessionUrl,
} from "./chains.mjs";
import { expandHomePath } from "./solana-tx.mjs";

export const DEFAULT_LOCAL_PROXY_URL = "http://127.0.0.1:8899";

function unquoteTomlValue(raw) {
  const trimmed = raw.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    const inner = trimmed.slice(1, -1);
    return trimmed.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner;
  }
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function stripInlineComment(valueStr) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < valueStr.length; i++) {
    const ch = valueStr[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inDouble) {
      escaped = true;
      continue;
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === "#" && !inSingle && !inDouble) return valueStr.slice(0, i).trim();
  }
  return valueStr.trim();
}

function quoteTomlString(str) {
  return `"${String(str).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Lightweight parser for `Anchor.toml` sections (e.g. `[provider]`, `[programs.mainnet]`, `[toolchain]`).
 */
export function parseAnchorToml(tomlText) {
  const sections = {};
  let currentSection = "__root__";
  sections[currentSection] = {};

  for (const rawLine of String(tomlText ?? "").split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const sectionMatch = trimmed.match(/^\[([^\]]+)\]\s*(?:#.*)?$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      if (!sections[currentSection]) sections[currentSection] = {};
      continue;
    }

    const eqIdx = rawLine.indexOf("=");
    if (eqIdx === -1) continue;
    const key = rawLine.slice(0, eqIdx).trim();
    const rawVal = stripInlineComment(rawLine.slice(eqIdx + 1));
    if (!key) continue;
    sections[currentSection][key] = unquoteTomlValue(rawVal);
  }

  const provider = sections.provider ?? {};
  const cluster = typeof provider.cluster === "string" ? provider.cluster : null;
  const wallet = typeof provider.wallet === "string" ? provider.wallet : null;
  const parsedSession = cluster ? parseHolosolSessionUrl(cluster) : null;

  return {
    sections,
    provider: {
      cluster,
      wallet,
      expandedWallet: wallet ? expandHomePath(wallet) : null,
      isHolosolSessionUrl: Boolean(parsedSession),
      sessionToken: parsedSession?.token ?? null,
      isHolosolX402Url: Boolean(cluster && /^https?:\/\/holosol\.xyz\/rpc\/?$/i.test(cluster)),
      isLocalProxyUrl: Boolean(cluster && /^https?:\/\/(127\.0\.0\.1|localhost):\d+/i.test(cluster)),
    },
  };
}

/**
 * Resolve the target `[provider].cluster` URL for `Anchor.toml` from Zero-SDK or x402 v2 options.
 */
export function resolveAnchorClusterUrl({
  sessionToken,
  sessionUrl,
  mode = "auto",
  baseUrl = HOLOSOL_UPSTREAM_URL,
  proxyUrl = DEFAULT_LOCAL_PROXY_URL,
  rpcUrl,
} = {}) {
  if (sessionUrl) {
    const parsed = parseHolosolSessionUrl(sessionUrl);
    if (!parsed) {
      throw new Error("Invalid sessionUrl: expected https://holosol.xyz/s/<token>");
    }
    if (parsed.family !== "solana") {
      throw new Error("Anchor.toml [provider].cluster requires a Solana /s/<token> URL, not an EVM chain URL");
    }
    return parsed.url;
  }
  if (sessionToken) {
    return buildHolosolSessionUrl(sessionToken, "solana", baseUrl);
  }
  if (rpcUrl) return String(rpcUrl).trim();
  const normalizedMode = String(mode ?? "auto").trim().toLowerCase();
  if (normalizedMode === "proxy" || normalizedMode === "local-proxy") {
    return String(proxyUrl || DEFAULT_LOCAL_PROXY_URL).trim();
  }
  if (normalizedMode === "x402" || normalizedMode === "direct" || normalizedMode === "auto") {
    return `${String(baseUrl || HOLOSOL_UPSTREAM_URL).replace(/\/+$/, "")}/rpc`;
  }
  throw new Error(`Unsupported Anchor.toml mode '${mode}'. Expected 'auto', 'x402', or 'proxy' (or pass sessionToken/sessionUrl).`);
}

/**
 * Idempotently patch `[provider]` in `Anchor.toml` with a Holosol Zero-SDK `/s/<token>`,
 * direct x402 v2 (`https://holosol.xyz/rpc`), or local proxy (`http://127.0.0.1:8899`) cluster URL
 * and optional wallet path, preserving existing comments and other sections.
 */
export function patchAnchorTomlProvider(tomlText, opts = {}) {
  const clusterUrl = resolveAnchorClusterUrl(opts);
  const walletPath = opts.wallet !== undefined ? String(opts.wallet).trim() : null;
  const eol = tomlText.includes("\r\n") ? "\r\n" : "\n";
  const lines = String(tomlText ?? "").length > 0 ? String(tomlText).split(/\r?\n/) : [];

  let providerHeaderIdx = -1;
  let providerEndIdx = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const m = trimmed.match(/^\[([^\]]+)\]\s*(?:#.*)?$/);
    if (!m) continue;
    if (m[1].trim() === "provider") {
      providerHeaderIdx = i;
      continue;
    }
    if (providerHeaderIdx !== -1) {
      providerEndIdx = i;
      break;
    }
  }

  if (providerHeaderIdx === -1) {
    const block = ["[provider]", `cluster = ${quoteTomlString(clusterUrl)}`];
    if (walletPath) block.push(`wallet = ${quoteTomlString(walletPath)}`);
    const prefix = lines.length > 0 && lines[lines.length - 1].trim() !== "" ? [""] : [];
    const combined = [...lines, ...prefix, ...block, ""];
    return {
      toml: combined.join(eol),
      cluster: clusterUrl,
      wallet: walletPath,
      createdSection: true,
    };
  }

  let clusterUpdated = false;
  let walletUpdated = false;
  const nextLines = [...lines];

  for (let i = providerHeaderIdx + 1; i < providerEndIdx; i++) {
    const line = nextLines[i];
    if (/^\s*cluster\s*=/.test(line)) {
      const indent = line.match(/^(\s*)/)?.[1] ?? "";
      nextLines[i] = `${indent}cluster = ${quoteTomlString(clusterUrl)}`;
      clusterUpdated = true;
    } else if (walletPath && /^\s*wallet\s*=/.test(line)) {
      const indent = line.match(/^(\s*)/)?.[1] ?? "";
      nextLines[i] = `${indent}wallet = ${quoteTomlString(walletPath)}`;
      walletUpdated = true;
    }
  }

  const inserts = [];
  if (!clusterUpdated) inserts.push(`cluster = ${quoteTomlString(clusterUrl)}`);
  if (walletPath && !walletUpdated) inserts.push(`wallet = ${quoteTomlString(walletPath)}`);
  if (inserts.length > 0) {
    nextLines.splice(providerHeaderIdx + 1, 0, ...inserts);
  }

  let out = nextLines.join(eol);
  if (!out.endsWith(eol)) out += eol;
  return {
    toml: out,
    cluster: clusterUrl,
    wallet: walletPath,
    createdSection: false,
  };
}

/**
 * Read, patch, and write an `Anchor.toml` file in place (creating it if it does not exist).
 */
export function writeAnchorTomlProvider(filePath, opts = {}) {
  const resolvedPath = path.resolve(expandHomePath(filePath));
  const existing = fs.existsSync(resolvedPath) ? fs.readFileSync(resolvedPath, "utf8") : "";
  const patched = patchAnchorTomlProvider(existing, opts);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  fs.writeFileSync(resolvedPath, patched.toml, "utf8");
  return {
    filePath: resolvedPath,
    ...patched,
  };
}

/**
 * Generate copy-pasteable `Anchor.toml` and environment snippets for Zero-SDK `/s/<token>`
 * (including optional EVM companion URLs across all 14 chains) or x402 v2 mode.
 */
export function generateAnchorTomlSnippet({
  sessionToken,
  sessionUrl,
  mode = "auto",
  wallet = "~/.config/solana/id.json",
  baseUrl = HOLOSOL_UPSTREAM_URL,
  proxyUrl = DEFAULT_LOCAL_PROXY_URL,
  includeEvmEnv = false,
} = {}) {
  const cluster = resolveAnchorClusterUrl({ sessionToken, sessionUrl, mode, baseUrl, proxyUrl });
  const parsed = parseHolosolSessionUrl(cluster);
  const toml = [
    "[provider]",
    `cluster = ${quoteTomlString(cluster)}`,
    `wallet = ${quoteTomlString(wallet)}`,
  ].join("\n");

  const envLines = [
    `ANCHOR_PROVIDER_URL=${cluster}`,
    `ANCHOR_WALLET=${wallet}`,
  ];

  let evmUrls = null;
  if (parsed && includeEvmEnv) {
    const all = buildAllSessionUrls(parsed.token, parsed.baseUrl);
    evmUrls = {};
    for (const [slug, url] of Object.entries(all)) {
      if (slug === "solana") continue;
      evmUrls[slug] = url;
      envLines.push(`HOLOSOL_${slug.toUpperCase()}_RPC_URL=${url}`);
    }
  }

  return {
    cluster,
    wallet,
    mode: parsed ? "zero-sdk-session" : cluster === HOLOSOL_RPC_URL ? "x402-v2" : "custom-or-proxy",
    toml,
    env: envLines.join("\n"),
    evmUrls,
  };
}

/**
 * Resolve Anchor provider settings from environment variables and an optional `Anchor.toml`.
 * Precedence: explicit env (`ANCHOR_PROVIDER_URL`, `HOLOSOL_SESSION_TOKEN`, `HOLOSOL_RPC_URL`)
 * -> `Anchor.toml` `[provider]` -> default `https://holosol.xyz/rpc`.
 */
export function resolveAnchorEnv({
  env = process.env,
  anchorTomlPath = null,
  cwd = process.cwd(),
  baseUrl = HOLOSOL_UPSTREAM_URL,
} = {}) {
  let tomlProvider = null;
  let resolvedTomlPath = null;

  const candidatePath = anchorTomlPath
    ? path.resolve(expandHomePath(anchorTomlPath))
    : path.resolve(cwd, "Anchor.toml");

  if (fs.existsSync(candidatePath)) {
    resolvedTomlPath = candidatePath;
    tomlProvider = parseAnchorToml(fs.readFileSync(candidatePath, "utf8")).provider;
  }

  const envProviderUrl = env.ANCHOR_PROVIDER_URL?.trim() || null;
  const envSessionToken = env.HOLOSOL_SESSION_TOKEN?.trim() || null;
  const envHolosolRpcUrl = env.HOLOSOL_RPC_URL?.trim() || null;
  const envWallet = env.ANCHOR_WALLET?.trim() || null;
  const envFacilitator = env.HOLOSOL_FACILITATOR?.trim() || "auto";

  let rpcUrl = null;
  let sessionToken = null;
  let source = "default";

  if (envProviderUrl) {
    rpcUrl = envProviderUrl;
    sessionToken = parseHolosolSessionUrl(envProviderUrl)?.token ?? envSessionToken;
    source = "env:ANCHOR_PROVIDER_URL";
  } else if (envSessionToken) {
    sessionToken = envSessionToken;
    rpcUrl = buildHolosolSessionUrl(envSessionToken, "solana", baseUrl);
    source = "env:HOLOSOL_SESSION_TOKEN";
  } else if (envHolosolRpcUrl) {
    rpcUrl = envHolosolRpcUrl;
    sessionToken = parseHolosolSessionUrl(envHolosolRpcUrl)?.token ?? null;
    source = "env:HOLOSOL_RPC_URL";
  } else if (tomlProvider?.cluster) {
    rpcUrl = tomlProvider.cluster;
    sessionToken = tomlProvider.sessionToken;
    source = "Anchor.toml";
  } else {
    rpcUrl = `${String(baseUrl || HOLOSOL_UPSTREAM_URL).replace(/\/+$/, "")}/rpc`;
    source = "default";
  }

  const walletPath = envWallet ?? tomlProvider?.wallet ?? null;

  return {
    rpcUrl,
    sessionToken,
    mode: parseHolosolSessionUrl(rpcUrl) ? "zero-sdk-session" : "x402-v2",
    walletPath,
    expandedWalletPath: walletPath ? expandHomePath(walletPath) : null,
    facilitator: envFacilitator,
    anchorTomlPath: resolvedTomlPath,
    source,
  };
}
