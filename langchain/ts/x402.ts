import {
  DEFAULT_HOLOSOL_BASE_URL,
  HOLOSOL_TREASURY,
  buildAllSessionUrls,
  buildHolosolRpcUrl,
  normalizeBaseUrl,
  resolveHolosolChain,
  validateSessionToken,
} from "./chains.ts";

export interface X402PaymentRequirement {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

export interface X402PaymentRequired {
  x402Version: number;
  error?: string;
  resource?: Record<string, unknown>;
  accepts: X402PaymentRequirement[];
  extensions?: Record<string, unknown>;
}

export interface X402SignerContext {
  chain: string;
  url: string;
  method: string;
  params: unknown[];
  selectedAccept?: X402PaymentRequirement;
}

export type X402PaymentSigner = (
  requirement: X402PaymentRequired,
  context: X402SignerContext,
) => Promise<string | Record<string, unknown>> | string | Record<string, unknown>;

export interface HolosolSessionRecord {
  token: string;
  credits?: number;
  usdValue?: number;
  rpcUrl: string;
  evmUrls: Record<string, string>;
  updatedAt: number;
}

export class HolosolSessionStore {
  private current: HolosolSessionRecord | null = null;
  private readonly baseUrl: string;

  constructor(opts: { baseUrl?: string; initialToken?: string } = {}) {
    this.baseUrl = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_HOLOSOL_BASE_URL);
    if (opts.initialToken) {
      this.setToken(opts.initialToken);
    }
  }

  getToken(): string | undefined {
    return this.current?.token;
  }

  getRecord(): HolosolSessionRecord | null {
    return this.current ? { ...this.current, evmUrls: { ...this.current.evmUrls } } : null;
  }

  setToken(token: string, meta: { credits?: number; usdValue?: number } = {}): HolosolSessionRecord {
    const clean = validateSessionToken(token);
    const allUrls = buildAllSessionUrls(clean, this.baseUrl);
    const { solana, ...evmUrls } = allUrls;
    this.current = {
      token: clean,
      credits: meta.credits,
      usdValue: meta.usdValue,
      rpcUrl: solana,
      evmUrls,
      updatedAt: Date.now(),
    };
    return this.getRecord()!;
  }

  updateCredits(credits: number): void {
    if (this.current) {
      this.current.credits = credits;
      this.current.updatedAt = Date.now();
    }
  }

  clear(): void {
    this.current = null;
  }
}

export function decodeBase64Json<T = Record<string, unknown>>(encoded: string): T {
  const normalized = encoded.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const raw = Buffer.from(padded, "base64").toString("utf8");
  return JSON.parse(raw) as T;
}

export function encodeBase64Json(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

export function parsePaymentRequired(
  headers: Headers,
  bodyText?: string,
): X402PaymentRequired | null {
  const headerVal = headers.get("payment-required") ?? headers.get("x-payment-required");
  if (headerVal) {
    try {
      const decoded = decodeBase64Json<X402PaymentRequired>(headerVal);
      if (decoded && Array.isArray(decoded.accepts)) {
        return decoded;
      }
    } catch {
      try {
        const parsed = JSON.parse(headerVal) as X402PaymentRequired;
        if (parsed && Array.isArray(parsed.accepts)) {
          return parsed;
        }
      } catch {
        // Fall through to body inspection.
      }
    }
  }

  if (bodyText) {
    try {
      const parsed = JSON.parse(bodyText) as Record<string, unknown>;
      if (Array.isArray(parsed.accepts)) {
        return {
          x402Version: Number(parsed.x402Version ?? 2),
          error: typeof parsed.error === "string" ? parsed.error : undefined,
          resource:
            parsed.resource && typeof parsed.resource === "object"
              ? (parsed.resource as Record<string, unknown>)
              : undefined,
          accepts: parsed.accepts as X402PaymentRequirement[],
          extensions:
            parsed.extensions && typeof parsed.extensions === "object"
              ? (parsed.extensions as Record<string, unknown>)
              : undefined,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function selectPreferredAccept(
  paymentRequired: X402PaymentRequired,
  preferredNetworks: readonly string[] = [
    "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    "eip155:8453",
  ],
): X402PaymentRequirement | undefined {
  for (const network of preferredNetworks) {
    const match = paymentRequired.accepts.find(
      (a) => a.network.toLowerCase() === network.toLowerCase(),
    );
    if (match) {
      return match;
    }
  }
  return paymentRequired.accepts[0];
}

export function encodePaymentSignatureHeader(
  signed: string | Record<string, unknown>,
): string {
  if (typeof signed === "string") {
    return signed.trim();
  }
  return encodeBase64Json(signed);
}

export interface HolosolRpcCallResult {
  ok: boolean;
  status: number;
  chain: string;
  endpoint: string;
  authMode: "zero-sdk-session" | "x402-v2" | "free-or-trial" | "payment-required";
  result?: unknown;
  rpcError?: unknown;
  creditsRemaining?: number;
  trialRemaining?: number;
  sessionToken?: string;
  paymentResponse?: Record<string, unknown> | string;
  paymentRequired?: X402PaymentRequired;
  zeroSdkGuide?: {
    claimEndpoint: string;
    sessionUrlTemplate: string;
    evmSessionUrlTemplate: string;
    treasury: typeof HOLOSOL_TREASURY;
  };
}

export interface HolosolRpcClientOptions {
  baseUrl?: string;
  sessionToken?: string;
  sessionStore?: HolosolSessionStore;
  paymentSigner?: X402PaymentSigner;
  preferredNetworks?: readonly string[];
  fetchImpl?: typeof fetch;
  userAgent?: string;
  extraHeaders?: Record<string, string>;
}

function parseOptionalInt(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

function parsePaymentResponseHeader(headers: Headers): Record<string, unknown> | string | undefined {
  const raw = headers.get("payment-response") ?? headers.get("x-payment-response");
  if (!raw) return undefined;
  try {
    return decodeBase64Json<Record<string, unknown>>(raw);
  } catch {
    return raw;
  }
}

export async function executeHolosolRpc(
  params: {
    chain?: string | number;
    method: string;
    rpcParams?: unknown[];
    sessionToken?: string;
    id?: number | string;
  },
  opts: HolosolRpcClientOptions = {},
): Promise<HolosolRpcCallResult> {
  const chainSpec = resolveHolosolChain(params.chain ?? "solana");
  const baseUrl = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_HOLOSOL_BASE_URL);
  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new Error("No fetch implementation available.");
  }

  const activeToken = params.sessionToken ?? opts.sessionStore?.getToken() ?? opts.sessionToken;
  const endpoint = buildHolosolRpcUrl(chainSpec.slug, {
    baseUrl,
    sessionToken: activeToken,
  });

  const rpcBody = JSON.stringify({
    jsonrpc: "2.0",
    id: params.id ?? 1,
    method: params.method,
    params: params.rpcParams ?? [],
  });

  const baseHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": opts.userAgent ?? "holosol-langchain-ts/0.1.0",
    ...(opts.extraHeaders ?? {}),
  };

  if (activeToken && !endpoint.includes(`/s/${activeToken}`)) {
    baseHeaders["X-Holosol-Session"] = activeToken;
  }

  const firstRes = await fetchFn(endpoint, {
    method: "POST",
    headers: baseHeaders,
    body: rpcBody,
  });

  const firstText = await firstRes.text();
  const firstCredits = parseOptionalInt(firstRes.headers.get("x-holosol-credits-remaining"));
  const firstTrial = parseOptionalInt(firstRes.headers.get("x-holosol-trial-remaining"));
  const returnedSession = firstRes.headers.get("x-holosol-session") ?? undefined;

  if (returnedSession && opts.sessionStore) {
    opts.sessionStore.setToken(returnedSession, { credits: firstCredits });
  } else if (firstCredits !== undefined && opts.sessionStore) {
    opts.sessionStore.updateCredits(firstCredits);
  }

  if (firstRes.status === 402) {
    const paymentRequired = parsePaymentRequired(firstRes.headers, firstText);

    if (opts.paymentSigner && paymentRequired) {
      const selectedAccept = selectPreferredAccept(paymentRequired, opts.preferredNetworks);
      const signed = await opts.paymentSigner(paymentRequired, {
        chain: chainSpec.slug,
        url: endpoint,
        method: params.method,
        params: params.rpcParams ?? [],
        selectedAccept,
      });
      const sigHeader = encodePaymentSignatureHeader(signed);

      const retryRes = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          ...baseHeaders,
          "PAYMENT-SIGNATURE": sigHeader,
        },
        body: rpcBody,
      });

      const retryText = await retryRes.text();
      const retryCredits = parseOptionalInt(retryRes.headers.get("x-holosol-credits-remaining"));
      const retrySession = retryRes.headers.get("x-holosol-session") ?? undefined;
      if (retrySession && opts.sessionStore) {
        opts.sessionStore.setToken(retrySession, { credits: retryCredits });
      } else if (retryCredits !== undefined && opts.sessionStore) {
        opts.sessionStore.updateCredits(retryCredits);
      }

      let parsedRetry: Record<string, unknown> = {};
      try {
        parsedRetry = JSON.parse(retryText) as Record<string, unknown>;
      } catch {
        parsedRetry = { raw: retryText };
      }

      return {
        ok: retryRes.ok && !parsedRetry.error,
        status: retryRes.status,
        chain: chainSpec.slug,
        endpoint,
        authMode: "x402-v2",
        result: parsedRetry.result,
        rpcError: parsedRetry.error,
        creditsRemaining: retryCredits,
        sessionToken: retrySession ?? activeToken,
        paymentResponse: parsePaymentResponseHeader(retryRes.headers),
      };
    }

    return {
      ok: false,
      status: 402,
      chain: chainSpec.slug,
      endpoint,
      authMode: "payment-required",
      creditsRemaining: firstCredits,
      trialRemaining: firstTrial,
      paymentRequired: paymentRequired ?? undefined,
      zeroSdkGuide: {
        claimEndpoint: `${baseUrl}/x402/claim`,
        sessionUrlTemplate: `${baseUrl}/s/<token>`,
        evmSessionUrlTemplate: `${baseUrl}/s/<token>/evm/<chain>`,
        treasury: HOLOSOL_TREASURY,
      },
    };
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(firstText) as Record<string, unknown>;
  } catch {
    parsed = { raw: firstText };
  }

  return {
    ok: firstRes.ok && !parsed.error,
    status: firstRes.status,
    chain: chainSpec.slug,
    endpoint,
    authMode: activeToken ? "zero-sdk-session" : "free-or-trial",
    result: parsed.result,
    rpcError: parsed.error,
    creditsRemaining: firstCredits,
    trialRemaining: firstTrial,
    sessionToken: returnedSession ?? activeToken,
    paymentResponse: parsePaymentResponseHeader(firstRes.headers),
  };
}
