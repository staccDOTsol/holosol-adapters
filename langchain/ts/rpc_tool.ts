import { HOLOSOL_CHAIN_SLUGS } from "./chains.ts";
import {
  HolosolLangChainToolBase,
  type JsonSchemaObject,
  type LangChainRunnableConfig,
} from "./tool_base.ts";
import {
  type HolosolRpcClientOptions,
  type HolosolSessionStore,
  type X402PaymentSigner,
  executeHolosolRpc,
} from "./x402.ts";

export interface HolosolRpcToolInput extends Record<string, unknown> {
  chain?: string;
  method: string;
  params?: unknown[];
  sessionToken?: string;
}

export interface HolosolRpcToolOptions extends HolosolRpcClientOptions {
  defaultChain?: string;
  name?: string;
}

export class HolosolRpcTool extends HolosolLangChainToolBase<HolosolRpcToolInput> {
  readonly name: string;
  readonly description =
    "Execute JSON-RPC calls across all 14 Holosol SuperRPC chains (Solana + 13 EVM chains including Base, Ethereum, Arbitrum, Optimism, Polygon, Avalanche, BNB, Monad, Sei, X Layer, HyperEVM, Elysium, Robinhood 4663). Supports 100x+ limits (10k getMultipleAccounts, 500k eth_getLogs), 5-call free read trial, Zero-SDK /s/<token> session URLs, and automatic x402 v2 payment negotiation.";

  readonly schema: JsonSchemaObject = {
    type: "object",
    required: ["method"],
    additionalProperties: false,
    properties: {
      chain: {
        type: "string",
        description: `Target chain slug or chainId (default: solana). Supported 14 chains: ${HOLOSOL_CHAIN_SLUGS.join(", ")}.`,
        enum: [...HOLOSOL_CHAIN_SLUGS],
      },
      method: {
        type: "string",
        description:
          "JSON-RPC method name (e.g., getSlot, getVersion, getMultipleAccounts, eth_chainId, eth_blockNumber, eth_getLogs).",
      },
      params: {
        type: "array",
        description: "JSON-RPC params array.",
        items: {},
      },
      sessionToken: {
        type: "string",
        description:
          "Optional Holosol Zero-SDK session token from /x402/claim to route via /s/<token>.",
      },
    },
  };

  private readonly defaultChain: string;
  private readonly clientOpts: HolosolRpcClientOptions;

  constructor(opts: HolosolRpcToolOptions = {}) {
    super();
    this.name = opts.name ?? "holosol_rpc";
    this.defaultChain = opts.defaultChain ?? "solana";
    this.clientOpts = {
      baseUrl: opts.baseUrl,
      sessionToken: opts.sessionToken,
      sessionStore: opts.sessionStore,
      paymentSigner: opts.paymentSigner,
      preferredNetworks: opts.preferredNetworks,
      fetchImpl: opts.fetchImpl,
      userAgent: opts.userAgent,
      extraHeaders: opts.extraHeaders,
    };
  }

  get sessionStore(): HolosolSessionStore | undefined {
    return this.clientOpts.sessionStore;
  }

  setPaymentSigner(signer: X402PaymentSigner): void {
    this.clientOpts.paymentSigner = signer;
  }

  protected async _call(
    input: HolosolRpcToolInput,
    _config?: LangChainRunnableConfig,
  ): Promise<string> {
    if (!input || typeof input.method !== "string" || !input.method.trim()) {
      throw new Error("HolosolRpcTool requires a non-empty 'method' string.");
    }
    if (input.params !== undefined && !Array.isArray(input.params)) {
      throw new Error("HolosolRpcTool 'params' must be an array when provided.");
    }

    const res = await executeHolosolRpc(
      {
        chain: input.chain ?? this.defaultChain,
        method: input.method.trim(),
        rpcParams: input.params ?? [],
        sessionToken: input.sessionToken,
      },
      this.clientOpts,
    );

    return JSON.stringify(res);
  }
}
