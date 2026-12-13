import {
  DEFAULT_HOLOSOL_BASE_URL,
  HOLOSOL_CHAIN_SLUGS,
  buildAllSessionUrls,
  normalizeBaseUrl,
  resolveHolosolChain,
} from "./chains.ts";
import {
  HolosolLangChainToolBase,
  type JsonSchemaObject,
  type LangChainRunnableConfig,
} from "./tool_base.ts";
import type { HolosolSessionStore } from "./x402.ts";

export interface HolosolClaimToolInput extends Record<string, unknown> {
  chain: string;
  txHash?: string;
  txSig?: string;
}

export interface HolosolClaimToolOptions {
  baseUrl?: string;
  sessionStore?: HolosolSessionStore;
  fetchImpl?: typeof fetch;
  userAgent?: string;
  name?: string;
}

export interface HolosolClaimResult {
  ok: boolean;
  status: number;
  chain: string;
  txId: string;
  token?: string;
  credits?: number;
  usdValue?: number;
  rpcUrl?: string;
  evmUrls?: Record<string, string>;
  error?: string;
  raw?: Record<string, unknown>;
}

const SOLANA_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{32,128}$/;
const EVM_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export class HolosolClaimTool extends HolosolLangChainToolBase<HolosolClaimToolInput> {
  readonly name: string;
  readonly description =
    "Claim a Zero-SDK Holosol SuperRPC plain-URL session via POST https://holosol.xyz/x402/claim from an on-chain native gas or stablecoin (USDC/USDT/USDG/NOFLOWERS) deposit across any of the 14 supported chains. Returns universal /s/<token> (Solana) and /s/<token>/evm/<chain> URLs and caches the token in the shared session store.";

  readonly schema: JsonSchemaObject = {
    type: "object",
    required: ["chain"],
    additionalProperties: false,
    properties: {
      chain: {
        type: "string",
        description: `Chain where the deposit transaction settled (${HOLOSOL_CHAIN_SLUGS.join(", ")}).`,
        enum: [...HOLOSOL_CHAIN_SLUGS],
      },
      txSig: {
        type: "string",
        description: "Solana base58 transaction signature (or EVM 0x transaction hash alias).",
      },
      txHash: {
        type: "string",
        description: "EVM 0x-prefixed 32-byte transaction hash (or Solana txSig alias).",
      },
    },
  };

  private readonly baseUrl: string;
  private readonly sessionStore?: HolosolSessionStore;
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;

  constructor(opts: HolosolClaimToolOptions = {}) {
    super();
    this.name = opts.name ?? "holosol_claim_session";
    this.baseUrl = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_HOLOSOL_BASE_URL);
    this.sessionStore = opts.sessionStore;
    this.fetchFn = opts.fetchImpl ?? globalThis.fetch;
    this.userAgent = opts.userAgent ?? "holosol-langchain-ts/0.1.0";
  }

  protected async _call(
    input: HolosolClaimToolInput,
    _config?: LangChainRunnableConfig,
  ): Promise<string> {
    const chainSpec = resolveHolosolChain(input.chain);
    const txId = String(input.txHash ?? input.txSig ?? "").trim();
    if (!txId) {
      throw new Error("HolosolClaimTool requires 'txSig' (Solana) or 'txHash' (EVM).");
    }

    if (chainSpec.family === "solana") {
      if (!SOLANA_SIG_RE.test(txId)) {
        throw new Error("Invalid Solana transaction signature format.");
      }
    } else {
      if (!EVM_HASH_RE.test(txId)) {
        throw new Error("Invalid EVM transaction hash format (expected 0x + 64 hex chars).");
      }
    }

    const payload: Record<string, string> =
      chainSpec.family === "solana"
        ? { chain: chainSpec.slug, txSig: txId }
        : { chain: chainSpec.slug, txHash: txId };

    const res = await this.fetchFn(`${this.baseUrl}/x402/claim`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": this.userAgent,
      },
      body: JSON.stringify(payload),
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }

    if (!res.ok) {
      const failure: HolosolClaimResult = {
        ok: false,
        status: res.status,
        chain: chainSpec.slug,
        txId,
        error: typeof parsed.error === "string" ? parsed.error : `HTTP ${res.status}`,
        raw: parsed,
      };
      return JSON.stringify(failure);
    }

    const token =
      typeof parsed.token === "string"
        ? parsed.token
        : typeof parsed.sessionToken === "string"
          ? parsed.sessionToken
          : undefined;

    const credits =
      typeof parsed.credits === "number"
        ? parsed.credits
        : typeof parsed.creditsRemaining === "number"
          ? parsed.creditsRemaining
          : undefined;

    const usdValue = typeof parsed.usdValue === "number" ? parsed.usdValue : undefined;

    let rpcUrl = typeof parsed.rpcUrl === "string" ? parsed.rpcUrl : undefined;
    let evmUrls: Record<string, string> | undefined =
      parsed.evmUrls && typeof parsed.evmUrls === "object"
        ? (parsed.evmUrls as Record<string, string>)
        : undefined;

    if (token) {
      const allUrls = buildAllSessionUrls(token, this.baseUrl);
      const { solana, ...restEvm } = allUrls;
      rpcUrl = rpcUrl ?? solana;
      evmUrls = evmUrls ?? restEvm;
      if (this.sessionStore) {
        this.sessionStore.setToken(token, { credits, usdValue });
      }
    }

    const success: HolosolClaimResult = {
      ok: true,
      status: res.status,
      chain: chainSpec.slug,
      txId,
      token,
      credits,
      usdValue,
      rpcUrl,
      evmUrls,
      raw: parsed,
    };
    return JSON.stringify(success);
  }
}
