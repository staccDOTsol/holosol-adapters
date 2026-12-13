import type { HolosolEvmChainSlug } from "./chains.js";

export const DEFAULT_LOCAL_PROXY_URL: string;

export interface ParsedAnchorProviderSection {
  cluster: string | null;
  wallet: string | null;
  expandedWallet: string | null;
  isHolosolSessionUrl: boolean;
  sessionToken: string | null;
  isHolosolX402Url: boolean;
  isLocalProxyUrl: boolean;
}

export interface ParsedAnchorToml {
  sections: Record<string, Record<string, string | number | boolean>>;
  provider: ParsedAnchorProviderSection;
}

export interface PatchAnchorTomlOptions {
  sessionToken?: string;
  sessionUrl?: string;
  mode?: "auto" | "x402" | "direct" | "proxy" | "local-proxy";
  baseUrl?: string;
  proxyUrl?: string;
  rpcUrl?: string;
  wallet?: string;
}

export interface PatchedAnchorTomlResult {
  toml: string;
  cluster: string;
  wallet: string | null;
  createdSection: boolean;
}

export interface WrittenAnchorTomlResult extends PatchedAnchorTomlResult {
  filePath: string;
}

export interface AnchorTomlSnippet {
  cluster: string;
  wallet: string;
  mode: "zero-sdk-session" | "x402-v2" | "custom-or-proxy";
  toml: string;
  env: string;
  evmUrls: Record<HolosolEvmChainSlug, string> | null;
}

export interface ResolvedAnchorEnv {
  rpcUrl: string;
  sessionToken: string | null;
  mode: "zero-sdk-session" | "x402-v2";
  walletPath: string | null;
  expandedWalletPath: string | null;
  facilitator: string;
  anchorTomlPath: string | null;
  source: string;
}

export function parseAnchorToml(tomlText: string): ParsedAnchorToml;
export function resolveAnchorClusterUrl(opts?: PatchAnchorTomlOptions): string;
export function patchAnchorTomlProvider(tomlText: string, opts?: PatchAnchorTomlOptions): PatchedAnchorTomlResult;
export function writeAnchorTomlProvider(filePath: string, opts?: PatchAnchorTomlOptions): WrittenAnchorTomlResult;
export function generateAnchorTomlSnippet(
  opts?: PatchAnchorTomlOptions & { includeEvmEnv?: boolean }
): AnchorTomlSnippet;
export function resolveAnchorEnv(opts?: {
  env?: Record<string, string | undefined>;
  anchorTomlPath?: string | null;
  cwd?: string;
  baseUrl?: string;
}): ResolvedAnchorEnv;
