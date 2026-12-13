import {
  HOLOSOL_DEFAULT_BASE_URL,
  HOLOSOL_DEFAULT_FTL_URL,
} from "./chains.mjs";
import { FtlClient } from "./ftl-client.mjs";
import { HolosolClient } from "./holosol-client.mjs";

export const HOLOSOL_SERVICE_TYPE = "holosol";

const runtimeContexts = new WeakMap();

export function readSetting(runtime, config, key, fallback = undefined) {
  if (config && config[key] !== undefined && config[key] !== null && config[key] !== "") {
    return config[key];
  }
  if (runtime && typeof runtime.getSetting === "function") {
    const val = runtime.getSetting(key);
    if (val !== undefined && val !== null && val !== "") return val;
  }
  if (typeof process !== "undefined" && process.env && process.env[key]) {
    return process.env[key];
  }
  return fallback;
}

export class HolosolService {
  static serviceType = HOLOSOL_SERVICE_TYPE;

  constructor(runtime, options = {}) {
    this.runtime = runtime ?? null;
    this.serviceType = HOLOSOL_SERVICE_TYPE;
    this.capabilityDescription =
      "14-chain Holosol SuperRPC (x402 v2 + Zero-SDK /x402/claim plain URLs) and FTL 37-DEX Solana LP firehose";

    const config = options.config ?? {};
    const baseUrl =
      options.baseUrl ?? readSetting(runtime, config, "HOLOSOL_BASE_URL", HOLOSOL_DEFAULT_BASE_URL);
    const ftlBaseUrl =
      options.ftlBaseUrl ??
      readSetting(runtime, config, "HOLOSOL_FTL_BASE_URL", HOLOSOL_DEFAULT_FTL_URL);
    const sessionToken =
      options.sessionToken ?? readSetting(runtime, config, "HOLOSOL_SESSION_TOKEN", null);
    const autoPaySetting = readSetting(runtime, config, "HOLOSOL_AUTO_PAY", "true");
    const autoPay =
      options.autoPay !== undefined
        ? Boolean(options.autoPay)
        : String(autoPaySetting).toLowerCase() !== "false";

    this.defaultChain =
      options.defaultChain ?? readSetting(runtime, config, "HOLOSOL_DEFAULT_CHAIN", "solana");

    this.holosol =
      options.holosolClient ??
      new HolosolClient({
        baseUrl,
        sessionToken: sessionToken || null,
        paymentSigner: options.paymentSigner ?? null,
        paymentPreferences: options.paymentPreferences ?? {},
        autoPay,
        timeoutMs: options.timeoutMs,
        fetch: options.fetch,
      });

    this.ftl =
      options.ftlClient ??
      new FtlClient({
        baseUrl: ftlBaseUrl,
        timeoutMs: options.timeoutMs,
        fetch: options.fetch,
      });

    this.ftlCache = {
      ts: 0,
      snapshot: null,
    };
  }

  static async start(runtime, options = {}) {
    const service = new HolosolService(runtime, options);
    if (runtime && typeof runtime === "object") {
      runtimeContexts.set(runtime, service);
    }
    return service;
  }

  async stop() {
    if (this.runtime && typeof this.runtime === "object") {
      runtimeContexts.delete(this.runtime);
    }
    this.ftlCache = { ts: 0, snapshot: null };
  }
}

export function getOrCreateHolosolService(runtime, pluginOptions = {}) {
  if (runtime && typeof runtime.getService === "function") {
    const registered = runtime.getService(HOLOSOL_SERVICE_TYPE);
    if (registered && registered.holosol && registered.ftl) {
      return registered;
    }
  }
  if (runtime && typeof runtime === "object" && runtimeContexts.has(runtime)) {
    return runtimeContexts.get(runtime);
  }
  const created = new HolosolService(runtime, pluginOptions);
  if (runtime && typeof runtime === "object") {
    runtimeContexts.set(runtime, created);
  }
  return created;
}
