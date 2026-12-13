import { DEFAULT_FTL_BASE_URL, normalizeBaseUrl } from "./chains.ts";
import {
  HolosolLangChainToolBase,
  type JsonSchemaObject,
  type LangChainRunnableConfig,
} from "./tool_base.ts";

export type FtlAction =
  | "feed"
  | "hot"
  | "venues"
  | "leaderboard"
  | "status"
  | "programs"
  | "composer_health"
  | "composer_learn"
  | "composer_intent"
  | "composer_yolo"
  | "quote"
  | "zap_plan";

export interface FtlFeedToolInput extends Record<string, unknown> {
  action?: FtlAction;
  limit?: number;
  venue?: string;
  chain?: string;
  program?: string;
  filter?: string;
  inputMint?: string;
  outputMint?: string;
  amount?: string | number;
  payload?: Record<string, unknown>;
}

export interface FtlFeedToolOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  userAgent?: string;
  name?: string;
}

const PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,48}$/;
const VENUE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

const FTL_ACTIONS: readonly FtlAction[] = [
  "feed",
  "hot",
  "venues",
  "leaderboard",
  "status",
  "programs",
  "composer_health",
  "composer_learn",
  "composer_intent",
  "composer_yolo",
  "quote",
  "zap_plan",
];

export class FtlFeedTool extends HolosolLangChainToolBase<FtlFeedToolInput> {
  readonly name: string;
  readonly description =
    "Query FTL (https://ftl.holosol.xyz), the live 37-DEX Solana LP firehose and mainnet lp-zap v4 atomic Composer (ETZVHjJs...). Supports live LP feed, hot tokens, 37 indexed DEX venues, wallet leaderboard, program researcher, swap quotes, and zap plans.";

  readonly schema: JsonSchemaObject = {
    type: "object",
    additionalProperties: false,
    properties: {
      action: {
        type: "string",
        description:
          "FTL action to execute (default: feed). Options: feed, hot, venues, leaderboard, status, programs, composer_health, composer_learn, composer_intent, composer_yolo, quote, zap_plan.",
        enum: [...FTL_ACTIONS],
      },
      limit: {
        type: "integer",
        description: "Max number of feed or hot token rows to return (1-200).",
      },
      venue: {
        type: "string",
        description: "Optional Solana DEX venue slug filter for feed (e.g. meteora-dlmm, pumpfun, raydium-clmm).",
      },
      chain: {
        type: "string",
        description: "Chain parameter for feed/leaderboard (default: solana).",
      },
      program: {
        type: "string",
        description: "Solana program pubkey required for composer_learn.",
      },
      filter: {
        type: "string",
        description: "Optional filter for programs action (e.g. known).",
      },
      inputMint: {
        type: "string",
        description: "Input SPL mint address for quote action.",
      },
      outputMint: {
        type: "string",
        description: "Output SPL mint address for quote action.",
      },
      amount: {
        type: "string",
        description: "Raw token amount for quote action.",
      },
      payload: {
        type: "object",
        description: "JSON body for POST composer_intent, composer_yolo, or zap_plan actions.",
      },
    },
  };

  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;

  constructor(opts: FtlFeedToolOptions = {}) {
    super();
    this.name = opts.name ?? "ftl_feed";
    this.baseUrl = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_FTL_BASE_URL);
    this.fetchFn = opts.fetchImpl ?? globalThis.fetch;
    this.userAgent = opts.userAgent ?? "holosol-langchain-ts/0.1.0";
  }

  private clampLimit(limit?: number): number | undefined {
    if (limit === undefined) return undefined;
    const n = Math.trunc(Number(limit));
    if (!Number.isFinite(n) || n < 1) {
      throw new Error("limit must be a positive integer.");
    }
    return Math.min(n, 200);
  }

  protected async _call(
    input: FtlFeedToolInput,
    _config?: LangChainRunnableConfig,
  ): Promise<string> {
    const action: FtlAction = input.action ?? "feed";
    if (!FTL_ACTIONS.includes(action)) {
      throw new Error(`Unsupported FTL action "${String(action)}".`);
    }

    let method: "GET" | "POST" = "GET";
    let path = "";
    const qs = new URLSearchParams();
    let body: string | undefined;

    switch (action) {
      case "feed": {
        path = "/api/feed";
        qs.set("chain", (input.chain ?? "solana").trim());
        const limit = this.clampLimit(input.limit ?? 20);
        if (limit !== undefined) qs.set("limit", String(limit));
        if (input.venue) {
          const venue = input.venue.trim();
          if (!VENUE_RE.test(venue)) {
            throw new Error("Invalid FTL venue slug.");
          }
          qs.set("venue", venue);
        }
        break;
      }
      case "hot": {
        path = "/api/tokens/hot";
        const limit = this.clampLimit(input.limit ?? 20);
        if (limit !== undefined) qs.set("limit", String(limit));
        break;
      }
      case "venues": {
        path = "/api/venues/solana";
        break;
      }
      case "leaderboard": {
        path = "/api/leaderboard/wallets";
        qs.set("chain", (input.chain ?? "solana").trim());
        break;
      }
      case "status": {
        path = "/api/status";
        break;
      }
      case "programs": {
        path = "/api/programs";
        if (input.filter) qs.set("filter", input.filter.trim());
        break;
      }
      case "composer_health": {
        path = "/api/composer/health";
        break;
      }
      case "composer_learn": {
        const program = String(input.program ?? "").trim();
        if (!PUBKEY_RE.test(program)) {
          throw new Error("composer_learn requires a valid base58 Solana program pubkey.");
        }
        method = "POST";
        path = `/api/composer/learn/${program}`;
        body = JSON.stringify(input.payload ?? {});
        break;
      }
      case "composer_intent": {
        method = "POST";
        path = "/api/composer/intent";
        body = JSON.stringify(input.payload ?? {});
        break;
      }
      case "composer_yolo": {
        method = "POST";
        path = "/api/composer/yolo";
        body = JSON.stringify(input.payload ?? {});
        break;
      }
      case "quote": {
        path = "/api/solana/quote";
        if (!input.inputMint || !input.outputMint || input.amount === undefined) {
          throw new Error("quote action requires inputMint, outputMint, and amount.");
        }
        if (!PUBKEY_RE.test(input.inputMint.trim()) || !PUBKEY_RE.test(input.outputMint.trim())) {
          throw new Error("inputMint and outputMint must be valid base58 mint addresses.");
        }
        qs.set("inputMint", input.inputMint.trim());
        qs.set("outputMint", input.outputMint.trim());
        qs.set("amount", String(input.amount));
        break;
      }
      case "zap_plan": {
        method = "POST";
        path = "/api/solana/zap/plan";
        body = JSON.stringify(input.payload ?? {});
        break;
      }
    }

    const queryString = qs.toString();
    const url = `${this.baseUrl}${path}${queryString ? `?${queryString}` : ""}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
    }

    const res = await this.fetchFn(url, {
      method,
      headers,
      body,
    });

    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // Preserve raw text when endpoint returns plain text.
    }

    return JSON.stringify({
      ok: res.ok,
      status: res.status,
      action,
      url,
      data,
    });
  }
}
