export const X402_VERSION = 2;

export function decodeBase64Json(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const normalized = raw.trim().replace(/-/g, "+").replace(/_/g, "/");
    const jsonStr = Buffer.from(normalized, "base64").toString("utf8");
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

export function encodeBase64Json(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      throw new Error("x402 payment payload string must not be empty");
    }
    return trimmed;
  }
  if (!value || typeof value !== "object") {
    throw new Error("x402 payment payload must be a non-null object or base64 string");
  }
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? null;
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v.join(", ") : String(v);
    }
  }
  return null;
}

export function parsePaymentRequired(response, parsedBody = null) {
  const headerVal = getHeader(response?.headers, "payment-required");
  const fromHeader = decodeBase64Json(headerVal);
  if (fromHeader && typeof fromHeader === "object") {
    return {
      x402Version: fromHeader.x402Version ?? X402_VERSION,
      error: fromHeader.error ?? null,
      resource: fromHeader.resource ?? null,
      accepts: Array.isArray(fromHeader.accepts) ? fromHeader.accepts : [],
      extensions: fromHeader.extensions ?? null,
      rawHeader: headerVal,
      source: "header",
    };
  }

  if (parsedBody && typeof parsedBody === "object") {
    const candidate = parsedBody.paymentRequired ?? parsedBody;
    if (Array.isArray(candidate.accepts) || candidate.x402Version) {
      return {
        x402Version: candidate.x402Version ?? X402_VERSION,
        error: candidate.error?.message ?? candidate.error ?? null,
        resource: candidate.resource ?? null,
        accepts: Array.isArray(candidate.accepts) ? candidate.accepts : [],
        extensions: candidate.extensions ?? null,
        rawHeader: null,
        source: "body",
      };
    }
  }

  return null;
}

export function parsePaymentResponse(response) {
  const headerVal =
    getHeader(response?.headers, "payment-response") ??
    getHeader(response?.headers, "x-payment-response");
  if (!headerVal) return null;
  return decodeBase64Json(headerVal) ?? { raw: headerVal };
}

export function extractHolosolMeta(response) {
  const creditsRaw = getHeader(response?.headers, "x-holosol-credits-remaining");
  const trialRaw = getHeader(response?.headers, "x-holosol-trial-remaining");
  const creditsRemaining =
    creditsRaw !== null && Number.isFinite(Number(creditsRaw)) ? Number(creditsRaw) : null;
  const trialRemaining =
    trialRaw !== null && Number.isFinite(Number(trialRaw)) ? Number(trialRaw) : null;

  return {
    creditsRemaining,
    trialRemaining,
    caller: getHeader(response?.headers, "x-holosol-caller"),
    discovery: getHeader(response?.headers, "x-holosol-discovery"),
    link: getHeader(response?.headers, "link"),
    paymentReceipt: parsePaymentResponse(response),
  };
}

export function selectPaymentOption(paymentRequired, preferences = {}) {
  const accepts = paymentRequired?.accepts;
  if (!Array.isArray(accepts) || accepts.length === 0) {
    return null;
  }

  const {
    preferredNetwork,
    preferredScheme = "exact",
    preferredAsset,
    preferredFacilitator,
  } = preferences;

  const score = (opt) => {
    let s = 0;
    if (preferredScheme && opt.scheme === preferredScheme) s += 8;
    if (
      preferredNetwork &&
      typeof opt.network === "string" &&
      opt.network.toLowerCase() === preferredNetwork.toLowerCase()
    ) {
      s += 16;
    }
    if (preferredAsset) {
      const target = preferredAsset.toLowerCase();
      const assetMatch =
        (typeof opt.asset === "string" && opt.asset.toLowerCase() === target) ||
        (typeof opt.extra?.symbol === "string" && opt.extra.symbol.toLowerCase() === target);
      if (assetMatch) s += 8;
    }
    if (
      preferredFacilitator &&
      typeof opt.extra?.facilitator === "string" &&
      opt.extra.facilitator.toLowerCase().includes(preferredFacilitator.toLowerCase())
    ) {
      s += 4;
    }
    // Prefer USDC exact options with a feePayer (0-gas facilitator flow) when no explicit preference is given
    if (!preferredAsset && String(opt.extra?.symbol || "").toUpperCase() === "USDC") s += 2;
    if (opt.extra?.feePayer) s += 1;
    return s;
  };

  let best = accepts[0];
  let bestScore = score(best);
  for (let i = 1; i < accepts.length; i += 1) {
    const candidateScore = score(accepts[i]);
    if (candidateScore > bestScore) {
      best = accepts[i];
      bestScore = candidateScore;
    }
  }
  return best;
}

export function encodePaymentSignature(paymentPayload) {
  return encodeBase64Json(paymentPayload);
}
