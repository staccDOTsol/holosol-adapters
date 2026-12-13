import {
  createFtlLpFeedAction,
  createHolosolClaimAction,
  createHolosolDiscoverAction,
  createHolosolRpcAction,
} from "./actions.mjs";
import {
  CHAIN_ALIASES,
  CHAIN_MAP,
  FTL_LP_ZAP_PROGRAM_ID,
  HOLOSOL_CHAINS,
  HOLOSOL_DEFAULT_BASE_URL,
  HOLOSOL_DEFAULT_FTL_URL,
  HOLOSOL_MCP_ID,
  HOLOSOL_MCP_URL,
  HOLOSOL_TREASURY,
  buildAllSessionUrls,
  buildRpcUrl,
  normalizeBaseUrl,
  requireChain,
  resolveChain,
  validateSessionToken,
} from "./chains.mjs";
import { FtlClient } from "./ftl-client.mjs";
import { HolosolClient } from "./holosol-client.mjs";
import {
  createFtlLpFeedProvider,
  createHolosolRpcProvider,
} from "./providers.mjs";
import {
  HOLOSOL_SERVICE_TYPE,
  HolosolService,
  getOrCreateHolosolService,
} from "./service.mjs";
import {
  X402_VERSION,
  decodeBase64Json,
  encodeBase64Json,
  encodePaymentSignature,
  extractHolosolMeta,
  parsePaymentRequired,
  parsePaymentResponse,
  selectPaymentOption,
} from "./x402.mjs";

export function createHolosolPlugin(options = {}) {
  const configuredOptions = { ...options };

  class ConfiguredHolosolService extends HolosolService {
    static serviceType = HOLOSOL_SERVICE_TYPE;

    static async start(runtime) {
      return HolosolService.start(runtime, configuredOptions);
    }
  }

  return {
    name: "@holosol/plugin-eliza",
    description:
      "14-chain Holosol SuperRPC (x402 v2 + Zero-SDK /x402/claim plain URLs) and FTL 37-DEX Solana LP firehose plugin for ElizaOS.",
    config: {
      HOLOSOL_BASE_URL: configuredOptions.baseUrl ?? HOLOSOL_DEFAULT_BASE_URL,
      HOLOSOL_FTL_BASE_URL: configuredOptions.ftlBaseUrl ?? HOLOSOL_DEFAULT_FTL_URL,
      HOLOSOL_DEFAULT_CHAIN: configuredOptions.defaultChain ?? "solana",
      HOLOSOL_SESSION_TOKEN: configuredOptions.sessionToken ?? "",
      HOLOSOL_AUTO_PAY: configuredOptions.autoPay === false ? "false" : "true",
    },
    async init(config = {}, runtime) {
      const merged = {
        ...configuredOptions,
        config: { ...(configuredOptions.config ?? {}), ...config },
      };
      if (config.HOLOSOL_BASE_URL) merged.baseUrl = config.HOLOSOL_BASE_URL;
      if (config.HOLOSOL_FTL_BASE_URL) merged.ftlBaseUrl = config.HOLOSOL_FTL_BASE_URL;
      if (config.HOLOSOL_SESSION_TOKEN) merged.sessionToken = config.HOLOSOL_SESSION_TOKEN;
      if (config.HOLOSOL_DEFAULT_CHAIN) merged.defaultChain = config.HOLOSOL_DEFAULT_CHAIN;
      if (config.HOLOSOL_AUTO_PAY !== undefined) {
        merged.autoPay = String(config.HOLOSOL_AUTO_PAY).toLowerCase() !== "false";
      }
      Object.assign(configuredOptions, merged);
      if (runtime) {
        await HolosolService.start(runtime, configuredOptions);
      }
    },
    actions: [
      createHolosolRpcAction(configuredOptions),
      createHolosolClaimAction(configuredOptions),
      createFtlLpFeedAction(configuredOptions),
      createHolosolDiscoverAction(configuredOptions),
    ],
    providers: [
      createHolosolRpcProvider(configuredOptions),
      createFtlLpFeedProvider(configuredOptions),
    ],
    services: [ConfiguredHolosolService],
  };
}

export const holosolPlugin = createHolosolPlugin();
export default holosolPlugin;

export {
  CHAIN_ALIASES,
  CHAIN_MAP,
  FTL_LP_ZAP_PROGRAM_ID,
  FtlClient,
  HOLOSOL_CHAINS,
  HOLOSOL_DEFAULT_BASE_URL,
  HOLOSOL_DEFAULT_FTL_URL,
  HOLOSOL_MCP_ID,
  HOLOSOL_MCP_URL,
  HOLOSOL_SERVICE_TYPE,
  HOLOSOL_TREASURY,
  HolosolClient,
  HolosolService,
  X402_VERSION,
  buildAllSessionUrls,
  buildRpcUrl,
  createFtlLpFeedAction,
  createFtlLpFeedProvider,
  createHolosolClaimAction,
  createHolosolDiscoverAction,
  createHolosolRpcAction,
  createHolosolRpcProvider,
  decodeBase64Json,
  encodeBase64Json,
  encodePaymentSignature,
  extractHolosolMeta,
  getOrCreateHolosolService,
  normalizeBaseUrl,
  parsePaymentRequired,
  parsePaymentResponse,
  requireChain,
  resolveChain,
  selectPaymentOption,
  validateSessionToken,
};
