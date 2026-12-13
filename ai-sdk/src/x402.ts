export interface X402Resource {
  url: string;
  serviceName?: string;
  description?: string;
  mimeType?: string;
  tags?: string[];
}

export interface X402PaymentAccept {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

export interface X402DynamicPricing {
  liveUsdPerCredit?: number;
  creditsRequired?: number;
  feePerCallUsd?: number;
  methodUsageMult?: number;
  callerTierMult?: number;
  effectiveCostPer1k?: number;
}

export interface X402PaymentRequired {
  x402Version: number;
  error?: string;
  resource?: X402Resource;
  accepts: X402PaymentAccept[];
  extensions?: Record<string, unknown> & {
    bazaar?: Record<string, unknown>;
    dynamicPricing?: X402DynamicPricing;
    manifestUrl?: string;
    agentGuide?: Record<string, unknown>;
  };
}

export interface X402PaymentSignaturePayload {
  x402Version: 2;
  accepted: X402PaymentAccept;
  payload: Record<string, unknown>;
  extensions?: Record<string, unknown>;
}

export interface X402PaymentResponse {
  success?: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  creditsCharged?: number;
  sessionToken?: string;
  raw?: unknown;
}

export interface HolosolMetaHeaders {
  creditsRequired?: number;
  creditsCharged?: number;
  creditsRemaining?: number;
  feeUsd?: number;
  priceUsdPerCredit?: number;
  usageMult?: number;
  callerMult?: number;
  trialRemaining?: number;
  autoChunks?: number;
  cache?: string;
  plane?: string;
  sessionToken?: string;
  paymentResponse?: X402PaymentResponse;
}

export interface X402SignContext {
  url: string;
  method: string;
  body?: string;
  chain?: string;
}

export type X402PaymentSigner = (
  challenge: X402PaymentRequired,
  selected: X402PaymentAccept,
  context: X402SignContext,
) => Promise<string | X402PaymentSignaturePayload> | string | X402PaymentSignaturePayload;

function decodeBase64Utf8(b64: string): string {
  const normalized = b64.trim().replace(/-/g, "+").replace(/_/g, "/");
  if (typeof Buffer !== "undefined") {
    return Buffer.from(normalized, "base64").toString("utf8");
  }
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeBase64Utf8(text: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(text, "utf8").toString("base64");
  }
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function decodePaymentRequired(headerOrJson: string): X402PaymentRequired {
  const trimmed = headerOrJson.trim();
  if (!trimmed) {
    throw new Error("Empty PAYMENT-REQUIRED header.");
  }
  const jsonText = trimmed.startsWith("{") ? trimmed : decodeBase64Utf8(trimmed);
  const parsed = JSON.parse(jsonText) as Partial<X402PaymentRequired>;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.accepts)) {
    throw new Error("Invalid x402 PAYMENT-REQUIRED payload: missing accepts array.");
  }
  return {
    x402Version: typeof parsed.x402Version === "number" ? parsed.x402Version : 2,
    error: parsed.error,
    resource: parsed.resource,
    accepts: parsed.accepts,
    extensions: parsed.extensions,
  };
}

export function encodePaymentSignature(
  payload: X402PaymentSignaturePayload,
  challenge?: X402PaymentRequired,
): string {
  const withBazaar: X402PaymentSignaturePayload = {
    ...payload,
    x402Version: 2,
  };
  if (
    challenge?.extensions?.bazaar &&
    (!withBazaar.extensions || !("bazaar" in withBazaar.extensions))
  ) {
    withBazaar.extensions = {
      ...(withBazaar.extensions ?? {}),
      bazaar: challenge.extensions.bazaar,
    };
  }
  return encodeBase64Utf8(JSON.stringify(withBazaar));
}

export function decodePaymentResponse(headerValue: string): X402PaymentResponse {
  const trimmed = headerValue.trim();
  if (!trimmed) return {};
  try {
    const jsonText = trimmed.startsWith("{") ? trimmed : decodeBase64Utf8(trimmed);
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    return {
      success: typeof parsed.success === "boolean" ? parsed.success : undefined,
      transaction:
        typeof parsed.transaction === "string"
          ? parsed.transaction
          : typeof parsed.txSig === "string"
            ? parsed.txSig
            : undefined,
      network: typeof parsed.network === "string" ? parsed.network : undefined,
      payer: typeof parsed.payer === "string" ? parsed.payer : undefined,
      creditsCharged:
        typeof parsed.creditsCharged === "number" ? parsed.creditsCharged : undefined,
      sessionToken:
        typeof parsed.sessionToken === "string"
          ? parsed.sessionToken
          : typeof parsed.token === "string"
            ? parsed.token
            : undefined,
      raw: parsed,
    };
  } catch {
    return { raw: trimmed };
  }
}

export interface SelectPaymentOptions {
  preferredNetworks?: string[];
  preferredSchemes?: string[];
  preferredFacilitators?: string[];
}

export function selectPaymentOption(
  accepts: readonly X402PaymentAccept[],
  options: SelectPaymentOptions = {},
): X402PaymentAccept {
  if (accepts.length === 0) {
    throw new Error("x402 challenge contains no payment accepts.");
  }
  const preferredSchemes = (options.preferredSchemes ?? ["exact"]).map((s) =>
    s.toLowerCase(),
  );
  const preferredNetworks = (
    options.preferredNetworks ?? [
      "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
      "eip155:8453",
      "eip155:1",
    ]
  ).map((n) => n.toLowerCase());
  const preferredFacilitators = (options.preferredFacilitators ?? []).map((f) =>
    f.toLowerCase(),
  );

  let best = accepts[0]!;
  let bestScore = -1;

  for (const candidate of accepts) {
    let score = 0;
    const scheme = candidate.scheme.toLowerCase();
    const network = candidate.network.toLowerCase();
    const facilitator = String(candidate.extra?.facilitator ?? "").toLowerCase();
    const symbol = String(candidate.extra?.symbol ?? "").toUpperCase();

    const schemeIdx = preferredSchemes.indexOf(scheme);
    if (schemeIdx !== -1) score += 100 - schemeIdx * 10;

    const netIdx = preferredNetworks.indexOf(network);
    if (netIdx !== -1) score += 50 - netIdx * 5;

    if (preferredFacilitators.length > 0) {
      const facIdx = preferredFacilitators.findIndex((f) => facilitator.includes(f));
      if (facIdx !== -1) score += 30 - facIdx * 5;
    }

    if (symbol === "USDC") score += 10;
    if (candidate.extra?.feePayer) score += 5;

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

function parseOptionalNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function parseHolosolMetaHeaders(headers: Headers): HolosolMetaHeaders {
  const meta: HolosolMetaHeaders = {
    creditsRequired: parseOptionalNumber(headers.get("x-holosol-credits-required")),
    creditsCharged: parseOptionalNumber(headers.get("x-holosol-credits-charged")),
    creditsRemaining: parseOptionalNumber(headers.get("x-holosol-credits-remaining")),
    feeUsd: parseOptionalNumber(headers.get("x-holosol-fee-usd")),
    priceUsdPerCredit: parseOptionalNumber(headers.get("x-holosol-price-usd-per-credit")),
    usageMult: parseOptionalNumber(headers.get("x-holosol-usage-mult")),
    callerMult: parseOptionalNumber(headers.get("x-holosol-caller-mult")),
    trialRemaining: parseOptionalNumber(headers.get("x-holosol-trial-remaining")),
    autoChunks: parseOptionalNumber(headers.get("x-holosol-auto-chunks")),
    cache: headers.get("x-holosol-cache") ?? undefined,
    plane: headers.get("x-holosol-plane") ?? undefined,
    sessionToken: headers.get("x-holosol-session") ?? undefined,
  };

  const paymentResp = headers.get("payment-response");
  if (paymentResp) {
    meta.paymentResponse = decodePaymentResponse(paymentResp);
    if (!meta.sessionToken && meta.paymentResponse.sessionToken) {
      meta.sessionToken = meta.paymentResponse.sessionToken;
    }
  }

  return meta;
}
