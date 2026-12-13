import {
  buildAllSessionUrls,
  estimateEthGetLogsCredits,
  estimateGmaCredits,
  EVM_TREASURY,
  extractSessionToken,
  FTL_BASE_URL,
  getRpcUrl,
  HOLOSOL_BASE_URL,
  HOLOSOL_CHAINS,
  LP_ZAP_V4_PROGRAM_ID,
  MAX_ETH_GET_LOGS_SPAN,
  MAX_GMA_PUBKEYS,
  normalizeBaseUrl,
  resolveChain,
  SOLANA_SOL_TREASURY,
  SOLANA_USDC_ATA,
  type HolosolChainInfo,
  type HolosolChainSlug,
} from "./chains.ts";
import {
  decodePaymentRequired,
  encodePaymentSignature,
  parseHolosolMetaHeaders,
  selectPaymentOption,
  type HolosolMetaHeaders,
  type SelectPaymentOptions,
  type X402PaymentRequired,
  type X402PaymentSigner,
} from "./x402.ts";

export interface HolosolClientOptions {
  /** Base URL for Holosol SuperRPC. Default: https://holosol.xyz */
  baseUrl?: string;
  /** Base URL for FTL 37-DEX Solana LP API. Default: https://ftl.holosol.xyz */
  ftlBaseUrl?: string;
  /**
   * Optional Zero-SDK session token or plain URL (`https://holosol.xyz/s/<token>`).
   * When set, all 14 chains route cleanly through `/s/<token>` & `/s/<token>/evm/<chain>`.
   */
  sessionToken?: string;
  /**
   * Optional x402 v2 payment signer invoked automatically on HTTP 402 responses.
   * May return a pre-encoded base64 PAYMENT-SIGNATURE header string or structured v2 payload.
   */
  signer?: X402PaymentSigner;
  /** Payment network/scheme/facilitator preferences when negotiating x402 v2. */
  paymentPreferences?: SelectPaymentOptions;
  /** Automatically cache reusable session tokens returned by /x402/claim or PAYMENT-RESPONSE. Default: true. */
  autoCacheSession?: boolean;
  /** Optional custom fetch implementation (useful for tests or custom proxies). */
  fetch?: typeof globalThis.fetch;
  /** Default request timeout in milliseconds. Default: 30000. */
  timeoutMs?: number;
  /** Optional extra headers sent on RPC requests (never logged). */
  headers?: Record<string, string>;
}

export interface RpcCallInput {
  chain: string;
  method: string;
  params?: unknown[];
  id?: number | string;
  /** Override session token for this single call (token or /s/<token> URL). */
  sessionToken?: string;
  /** Force returning the 402 payment quote instead of signing even if a signer is configured. */
  dryRun?: boolean;
}

export interface RpcCallSuccess {
  ok: true;
  status: 200;
  chain: HolosolChainSlug;
  endpoint: string;
  authMode: "zero-sdk-session" | "x402-v2" | "free-or-trial";
  method: string;
  result: unknown;
  rpcError?: { code: number; message: string; data?: unknown };
  meta: HolosolMetaHeaders;
}

export interface RpcCallPaymentRequired {
  ok: false;
  status: 402;
  paymentRequired: true;
  chain: HolosolChainSlug;
  endpoint: string;
  method: string;
  challenge: X402PaymentRequired;
  meta: HolosolMetaHeaders;
  zeroSdkInstructions: {
    claimEndpoint: string;
    sessionUrlTemplate: string;
    evmSessionUrlTemplate: string;
    solanaUsdcAta: string;
    solanaSolTreasury: string;
    evmTreasury: string;
    hint: string;
  };
}

export type RpcCallResult = RpcCallSuccess | RpcCallPaymentRequired;

export interface GetMultipleAccountsInput {
  pubkeys: string[];
  encoding?: "base58" | "base64" | "base64+zstd" | "jsonParsed";
  commitment?: "processed" | "confirmed" | "finalized";
  dataSlice?: { offset: number; length: number };
  minContextSlot?: number;
  sessionToken?: string;
  dryRun?: boolean;
}

export interface EthGetLogsInput {
  chain: string;
  fromBlock: number | string;
  toBlock: number | string;
  address?: string | string[];
  topics?: Array<string | string[] | null>;
  sessionToken?: string;
  dryRun?: boolean;
}

export interface ClaimSessionInput {
  txSig: string;
  chain?: string;
  /** Persist claimed session token onto this client for subsequent calls. Default: true. */
  activate?: boolean;
}

export interface ClaimSessionResult {
  ok: true;
  status: number;
  chain: string;
  txSig: string;
  sessionToken: string;
  solanaRpcUrl: string;
  evmUrlTemplate: string;
  urlsByChain: Record<HolosolChainSlug, string>;
  credits?: number;
  usdValue?: number;
  raw: Record<string, unknown>;
}

export interface FtlFeedInput {
  chain?: string;
  limit?: number;
  venue?: string;
}

function toHexBlock(block: number | string): { hex: string; numeric?: number } {
  if (typeof block === "number") {
    if (!Number.isInteger(block) || block < 0) {
      throw new Error(`Invalid block number "${block}": must be a non-negative integer.`);
    }
    return { hex: `0x${block.toString(16)}`, numeric: block };
  }
  const trimmed = block.trim().toLowerCase();
  if (
    trimmed === "latest" ||
    trimmed === "earliest" ||
    trimmed === "pending" ||
    trimmed === "safe" ||
    trimmed === "finalized"
  ) {
    return { hex: trimmed };
  }
  if (trimmed.startsWith("0x")) {
    const parsed = Number.parseInt(trimmed, 16);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error(`Invalid hex block "${block}".`);
    }
    return { hex: `0x${parsed.toString(16)}`, numeric: parsed };
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return { hex: `0x${parsed.toString(16)}`, numeric: parsed };
  }
  throw new Error(
    `Invalid block identifier "${block}". Use a non-negative integer, 0x-hex string, or block tag (latest/finalized/safe/earliest/pending).`,
  );
}

export class HolosolClient {
  readonly baseUrl: string;
  readonly ftlBaseUrl: string;
  private sessionToken?: string;
  private readonly signer?: X402PaymentSigner;
  private readonly paymentPreferences?: SelectPaymentOptions;
  private readonly autoCacheSession: boolean;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;
  private readonly extraHeaders: Record<string, string>;
  private rpcId = 1;

  constructor(options: HolosolClientOptions = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? HOLOSOL_BASE_URL);
    this.ftlBaseUrl = normalizeBaseUrl(options.ftlBaseUrl ?? FTL_BASE_URL);
    this.sessionToken = options.sessionToken
      ? extractSessionToken(options.sessionToken)
      : undefined;
    this.signer = options.signer;
    this.paymentPreferences = options.paymentPreferences;
    this.autoCacheSession = options.autoCacheSession ?? true;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.extraHeaders = { ...(options.headers ?? {}) };
  }

  getSessionToken(): string | undefined {
    return this.sessionToken;
  }

  setSessionToken(tokenOrUrl: string | undefined): void {
    this.sessionToken = tokenOrUrl ? extractSessionToken(tokenOrUrl) : undefined;
  }

  getEndpointUrl(chainOrAlias: string | number, overrideSessionToken?: string): string {
    const token = overrideSessionToken
      ? extractSessionToken(overrideSessionToken)
      : this.sessionToken;
    return getRpcUrl(chainOrAlias, {
      baseUrl: this.baseUrl,
      sessionToken: token,
    });
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: init.signal ?? controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private buildZeroSdkInstructions() {
    return {
      claimEndpoint: `${this.baseUrl}/x402/claim`,
      sessionUrlTemplate: `${this.baseUrl}/s/<token>`,
      evmSessionUrlTemplate: `${this.baseUrl}/s/<token>/evm/<chain>`,
      solanaUsdcAta: SOLANA_USDC_ATA,
      solanaSolTreasury: SOLANA_SOL_TREASURY,
      evmTreasury: EVM_TREASURY,
      hint: `Send Solana USDC to ${SOLANA_USDC_ATA} or SOL to ${SOLANA_SOL_TREASURY}, then call holosol_claim_session ({ chain: "solana", txSig }) -> plain drop-in URL ${this.baseUrl}/s/<token> (or pay per-call via x402 v2 PAYMENT-SIGNATURE).`,
    };
  }

  async rpcCall(input: RpcCallInput): Promise<RpcCallResult> {
    const chain = resolveChain(input.chain);
    const activeToken = input.sessionToken
      ? extractSessionToken(input.sessionToken)
      : this.sessionToken;
    const endpoint = getRpcUrl(chain.slug, {
      baseUrl: this.baseUrl,
      sessionToken: activeToken,
    });

    const id = input.id ?? this.rpcId++;
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: input.method,
      params: input.params ?? [],
    });

    const baseHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...this.extraHeaders,
    };

    const initialResponse = await this.fetchWithTimeout(endpoint, {
      method: "POST",
      headers: baseHeaders,
      body,
    });

    const initialMeta = parseHolosolMetaHeaders(initialResponse.headers);

    if (initialResponse.status === 402) {
      const challenge = await this.extractChallenge(initialResponse);

      if (this.signer && !input.dryRun) {
        const selected = selectPaymentOption(challenge.accepts, this.paymentPreferences);
        const signed = await this.signer(challenge, selected, {
          url: endpoint,
          method: "POST",
          body,
          chain: chain.slug,
        });
        const paymentHeader =
          typeof signed === "string"
            ? signed
            : encodePaymentSignature(signed, challenge);

        const retryResponse = await this.fetchWithTimeout(endpoint, {
          method: "POST",
          headers: {
            ...baseHeaders,
            "PAYMENT-SIGNATURE": paymentHeader,
          },
          body,
        });

        const retryMeta = parseHolosolMetaHeaders(retryResponse.headers);
        if (retryResponse.status === 402) {
          const retryChallenge = await this.extractChallenge(retryResponse);
          return {
            ok: false,
            status: 402,
            paymentRequired: true,
            chain: chain.slug,
            endpoint,
            method: input.method,
            challenge: retryChallenge,
            meta: retryMeta,
            zeroSdkInstructions: this.buildZeroSdkInstructions(),
          };
        }

        if (!retryResponse.ok) {
          const errText = await retryResponse.text();
          throw new Error(
            `Holosol x402 retry failed on ${chain.slug} (${retryResponse.status}): ${errText.slice(0, 400)}`,
          );
        }

        if (this.autoCacheSession && retryMeta.sessionToken) {
          this.sessionToken = extractSessionToken(retryMeta.sessionToken);
        }

        const retryJson = (await retryResponse.json()) as {
          result?: unknown;
          error?: { code: number; message: string; data?: unknown };
        };

        return {
          ok: true,
          status: 200,
          chain: chain.slug,
          endpoint,
          authMode: "x402-v2",
          method: input.method,
          result: retryJson.result,
          rpcError: retryJson.error,
          meta: retryMeta,
        };
      }

      return {
        ok: false,
        status: 402,
        paymentRequired: true,
        chain: chain.slug,
        endpoint,
        method: input.method,
        challenge,
        meta: initialMeta,
        zeroSdkInstructions: this.buildZeroSdkInstructions(),
      };
    }

    if (!initialResponse.ok) {
      const errText = await initialResponse.text();
      throw new Error(
        `Holosol RPC error on ${chain.slug} (${initialResponse.status}): ${errText.slice(0, 400)}`,
      );
    }

    if (this.autoCacheSession && initialMeta.sessionToken && !activeToken) {
      this.sessionToken = extractSessionToken(initialMeta.sessionToken);
    }

    const json = (await initialResponse.json()) as {
      result?: unknown;
      error?: { code: number; message: string; data?: unknown };
    };

    return {
      ok: true,
      status: 200,
      chain: chain.slug,
      endpoint,
      authMode: activeToken ? "zero-sdk-session" : "free-or-trial",
      method: input.method,
      result: json.result,
      rpcError: json.error,
      meta: initialMeta,
    };
  }

  private async extractChallenge(response: Response): Promise<X402PaymentRequired> {
    const header = response.headers.get("payment-required");
    if (header) {
      return decodePaymentRequired(header);
    }
    const text = await response.text();
    try {
      const body = JSON.parse(text) as Partial<X402PaymentRequired> & {
        error?: string | { message?: string };
      };
      if (Array.isArray(body.accepts)) {
        return {
          x402Version: typeof body.x402Version === "number" ? body.x402Version : 2,
          error: typeof body.error === "string" ? body.error : body.error?.message,
          resource: body.resource,
          accepts: body.accepts,
          extensions: body.extensions,
        };
      }
      return {
        x402Version: 2,
        error:
          typeof body.error === "string"
            ? body.error
            : body.error?.message ?? "Payment Required",
        accepts: [],
      };
    } catch {
      return {
        x402Version: 2,
        error: text.slice(0, 300) || "Payment Required",
        accepts: [],
      };
    }
  }

  /**
   * Solana 10k gMA (`getMultipleAccounts`) — up to 10,000 pubkeys in one auto-chunked call
   * (100x standard 100-key RPC cap; server auto-chunks <= 100 and merges in exact input order).
   */
  async getMultipleAccounts(input: GetMultipleAccountsInput) {
    if (!Array.isArray(input.pubkeys) || input.pubkeys.length === 0) {
      throw new Error("pubkeys must be a non-empty array of Solana base58 addresses.");
    }
    if (input.pubkeys.length > MAX_GMA_PUBKEYS) {
      throw new Error(
        `pubkeys length (${input.pubkeys.length}) exceeds Holosol 10k gMA limit (${MAX_GMA_PUBKEYS}).`,
      );
    }

    const config: Record<string, unknown> = {
      encoding: input.encoding ?? "base64",
    };
    if (input.commitment) config.commitment = input.commitment;
    if (input.dataSlice) config.dataSlice = input.dataSlice;
    if (typeof input.minContextSlot === "number") {
      config.minContextSlot = input.minContextSlot;
    }

    const estimatedCredits = estimateGmaCredits(input.pubkeys.length);
    const response = await this.rpcCall({
      chain: "solana",
      method: "getMultipleAccounts",
      params: [input.pubkeys, config],
      sessionToken: input.sessionToken,
      dryRun: input.dryRun,
    });

    return {
      ...response,
      pubkeyCount: input.pubkeys.length,
      estimatedCredits,
    };
  }

  /**
   * EVM 500k `eth_getLogs` across all 13 EVM chains — up to 500,000-block span in one
   * auto-split call (50x incumbent 10k block limit; server auto-splits <= 5,000 block chunks).
   */
  async ethGetLogs(input: EthGetLogsInput) {
    const chain = resolveChain(input.chain);
    if (chain.family !== "evm") {
      throw new Error(
        `eth_getLogs is only supported on EVM chains (received "${input.chain}").`,
      );
    }

    const from = toHexBlock(input.fromBlock);
    const to = toHexBlock(input.toBlock);

    let blockSpan: number | undefined;
    let estimatedCredits: number | undefined;

    if (from.numeric !== undefined && to.numeric !== undefined) {
      if (from.numeric > to.numeric) {
        throw new Error(
          `fromBlock (${from.numeric}) cannot be greater than toBlock (${to.numeric}).`,
        );
      }
      blockSpan = to.numeric - from.numeric + 1;
      if (blockSpan > MAX_ETH_GET_LOGS_SPAN) {
        throw new Error(
          `Block span (${blockSpan}) exceeds Holosol 500k eth_getLogs limit (${MAX_ETH_GET_LOGS_SPAN}).`,
        );
      }
      estimatedCredits = estimateEthGetLogsCredits(blockSpan);
    }

    const filter: Record<string, unknown> = {
      fromBlock: from.hex,
      toBlock: to.hex,
    };
    if (input.address !== undefined) filter.address = input.address;
    if (input.topics !== undefined) filter.topics = input.topics;

    const response = await this.rpcCall({
      chain: chain.slug,
      method: "eth_getLogs",
      params: [filter],
      sessionToken: input.sessionToken,
      dryRun: input.dryRun,
    });

    return {
      ...response,
      fromBlockHex: from.hex,
      toBlockHex: to.hex,
      blockSpan,
      estimatedCredits,
    };
  }

  /**
   * Zero-SDK Plain-URL Session Claim (`POST /x402/claim`):
   * Exchange a Solana mainnet USDC/SOL transfer signature for a reusable plain drop-in URL
   * (`/s/<token>` for Solana and `/s/<token>/evm/<chain>` across all 13 EVM chains).
   */
  async claimSession(input: ClaimSessionInput): Promise<ClaimSessionResult> {
    const txSig = input.txSig?.trim();
    if (!txSig) {
      throw new Error("txSig must be a non-empty on-chain transaction signature.");
    }
    const chain = (input.chain ?? "solana").trim().toLowerCase();
    const url = `${this.baseUrl}/x402/claim`;

    const response = await this.fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...this.extraHeaders,
      },
      body: JSON.stringify({ chain, txSig }),
    });

    const rawText = await response.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = { rawText };
    }

    if (!response.ok) {
      const msg =
        typeof parsed.error === "string"
          ? parsed.error
          : typeof parsed.message === "string"
            ? parsed.message
            : rawText.slice(0, 300);
      throw new Error(`Holosol /x402/claim failed (${response.status}): ${msg}`);
    }

    const rawToken =
      (typeof parsed.sessionToken === "string" && parsed.sessionToken) ||
      (typeof parsed.token === "string" && parsed.token) ||
      (typeof parsed.rpcUrl === "string" && extractSessionToken(parsed.rpcUrl)) ||
      (typeof parsed.url === "string" && extractSessionToken(parsed.url));

    if (!rawToken) {
      throw new Error(
        "Holosol /x402/claim succeeded but did not return a sessionToken, token, or /s/<token> URL.",
      );
    }

    const sessionToken = extractSessionToken(rawToken);
    if (input.activate !== false && this.autoCacheSession) {
      this.sessionToken = sessionToken;
    }

    const urlsByChain = buildAllSessionUrls(sessionToken, this.baseUrl);
    const credits =
      typeof parsed.credits === "number"
        ? parsed.credits
        : typeof parsed.creditsAdded === "number"
          ? parsed.creditsAdded
          : typeof parsed.balanceCredits === "number"
            ? parsed.balanceCredits
            : undefined;
    const usdValue =
      typeof parsed.usdValue === "number"
        ? parsed.usdValue
        : typeof parsed.usd === "number"
          ? parsed.usd
          : undefined;

    return {
      ok: true,
      status: response.status,
      chain,
      txSig,
      sessionToken,
      solanaRpcUrl: urlsByChain.solana,
      evmUrlTemplate: `${this.baseUrl}/s/${encodeURIComponent(sessionToken)}/evm/{chain}`,
      urlsByChain,
      credits,
      usdValue,
      raw: parsed,
    };
  }

  getChains(): {
    count: number;
    chains: Array<HolosolChainInfo & { activeEndpoint: string }>;
    sessionActive: boolean;
  } {
    return {
      count: HOLOSOL_CHAINS.length,
      sessionActive: Boolean(this.sessionToken),
      chains: HOLOSOL_CHAINS.map((chain) => ({
        ...chain,
        activeEndpoint: this.getEndpointUrl(chain.slug),
      })),
    };
  }

  async getPricing(): Promise<unknown> {
    const response = await this.fetchWithTimeout(`${this.baseUrl}/x402/pricing`, {
      method: "GET",
      headers: { Accept: "application/json", ...this.extraHeaders },
    });
    if (!response.ok) {
      throw new Error(`Holosol /x402/pricing failed (${response.status}).`);
    }
    return response.json();
  }

  async getFtlFeed(input: FtlFeedInput = {}): Promise<{
    chain: string;
    venue?: string;
    count: number;
    events: unknown[];
  }> {
    const chain = (input.chain ?? "solana").trim().toLowerCase();
    const limit = Math.min(Math.max(Math.trunc(input.limit ?? 25), 1), 200);
    const params = new URLSearchParams({
      chain,
      limit: String(limit),
    });
    if (input.venue && input.venue.trim()) {
      params.set("venue", input.venue.trim());
    }
    const url = `${this.ftlBaseUrl}/api/feed?${params.toString()}`;
    const response = await this.fetchWithTimeout(url, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`FTL /api/feed failed (${response.status}).`);
    }
    const data = await response.json();
    const events = Array.isArray(data)
      ? data
      : Array.isArray((data as { events?: unknown[] })?.events)
        ? (data as { events: unknown[] }).events
        : [];
    return {
      chain,
      venue: input.venue?.trim() || undefined,
      count: events.length,
      events,
    };
  }

  async getFtlVenues(): Promise<unknown> {
    const response = await this.fetchWithTimeout(`${this.ftlBaseUrl}/api/venues/solana`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`FTL /api/venues/solana failed (${response.status}).`);
    }
    return response.json();
  }

  async getFtlStatus(): Promise<unknown> {
    const response = await this.fetchWithTimeout(`${this.ftlBaseUrl}/api/status`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`FTL /api/status failed (${response.status}).`);
    }
    return response.json();
  }

  async getFtlLeaderboard(chain = "solana"): Promise<unknown> {
    const params = new URLSearchParams({ chain: chain.trim().toLowerCase() });
    const response = await this.fetchWithTimeout(
      `${this.ftlBaseUrl}/api/leaderboard/wallets?${params.toString()}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
      },
    );
    if (!response.ok) {
      throw new Error(`FTL /api/leaderboard/wallets failed (${response.status}).`);
    }
    return response.json();
  }

  async getFtlComposerHealth(): Promise<unknown> {
    const response = await this.fetchWithTimeout(`${this.ftlBaseUrl}/api/composer/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`FTL /api/composer/health failed (${response.status}).`);
    }
    const data = (await response.json()) as Record<string, unknown>;
    return {
      lpZapProgramId: LP_ZAP_V4_PROGRAM_ID,
      ...data,
    };
  }
}
