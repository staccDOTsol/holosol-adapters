/**
 * SolanaAgentKit Action definitions for Holosol SuperRPC (14 chains, 10k gMA, /x402/claim)
 * and FTL v4.1.0 Atomic Composer (lp-zap ETZVHjJs..., 37 Solana DEXs).
 *
 * Conforms strictly to `sendaifun/solana-agent-kit` v2 `Action` interface:
 * `{ name, similes, description, examples, schema, handler }`.
 */

import {
  FTL_LP_ZAP_PROGRAM_ID,
  HOLOSOL_CHAIN_SLUGS,
  HOLOSOL_MAX_GMA_KEYS,
} from "./constants.mjs";
import {
  ftlComposerBatch,
  ftlComposerIntent,
  ftlComposerLearn,
  ftlComposerYolo,
  ftlGetFeed,
  ftlListVenues,
  getFtlComposerInfo,
} from "./ftl.mjs";
import {
  claimHolosolSession,
  getMultipleAccounts10k,
  holosolGetLogs500k,
  holosolGetPricing,
  holosolRpcCall,
} from "./holosol.mjs";
import { getSchemaBuilder } from "./schema.mjs";

function withAgent(ctx, agent) {
  if (!agent || ctx.agent === agent) return ctx;
  return { ...ctx, agent };
}

/**
 * Builds the full `Action[]` array bound to a Holosol plugin context.
 */
export function createHolosolActions(ctx, customZod = null) {
  const z = getSchemaBuilder(customZod);

  const getMultipleAccountsAction = {
    name: "HOLOSOL_GET_MULTIPLE_ACCOUNTS",
    similes: [
      "holosol 10k getMultipleAccounts",
      "batch fetch solana accounts",
      "get multiple accounts 10k",
      "holosol gMA",
      "fetch up to 10000 solana accounts",
    ],
    description:
      `Fetch up to ${HOLOSOL_MAX_GMA_KEYS} Solana accounts in a single auto-chunked RPC call (100x standard limit) ` +
      "via Holosol SuperRPC using either x402 v2 auto-payment or a Zero-SDK /s/<token> session URL.",
    examples: [
      [
        {
          input: {
            pubkeys: [
              "So11111111111111111111111111111111111111112",
              "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            ],
            encoding: "jsonParsed",
          },
          output: {
            status: "success",
            chain: "solana",
            count: 2,
            nonNullCount: 2,
            chunksRequested: 1,
          },
          explanation: "Fetch multiple Solana accounts in one exact-order Holosol 10k gMA call.",
        },
      ],
    ],
    schema: z.object({
      pubkeys: z
        .array(z.string().min(32).max(44))
        .min(1)
        .max(HOLOSOL_MAX_GMA_KEYS)
        .describe("Array of 1 to 10,000 base58 Solana account public keys"),
      encoding: z
        .enum(["base64", "base64+zstd", "jsonParsed", "base58"])
        .default("base64")
        .describe("Account data encoding"),
      commitment: z
        .enum(["processed", "confirmed", "finalized"])
        .default("confirmed")
        .describe("Solana commitment level"),
      clientChunkSize: z
        .number()
        .int()
        .min(1)
        .max(HOLOSOL_MAX_GMA_KEYS)
        .optional()
        .describe("Optional client-side chunk size (defaults to single server-side 10k auto-chunked request)"),
    }),
    handler: async (agent, input) => {
      const result = await getMultipleAccounts10k(withAgent(ctx, agent), input.pubkeys, {
        encoding: input.encoding,
        commitment: input.commitment,
        clientChunkSize: input.clientChunkSize,
      });
      return { status: "success", ...result };
    },
  };

  const claimSessionAction = {
    name: "HOLOSOL_CLAIM_SESSION",
    similes: [
      "holosol x402 claim",
      "claim zero-sdk rpc url",
      "claim holosol session token",
      "top up holosol plain rpc url",
      "convert deposit tx to holosol /s/token url",
    ],
    description:
      "Claim a universal Zero-SDK plain RPC URL (`https://holosol.xyz/s/<token>` for Solana and " +
      "`https://holosol.xyz/s/<token>/evm/<chain>` for all 13 EVM chains) via POST /x402/claim " +
      "using any verified native gas or USDC/USDT/USDG/NOFLOWERS deposit transaction across all 14 chains.",
    examples: [
      [
        {
          input: {
            chain: "solana",
            txSig: "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW",
          },
          output: {
            status: "success",
            chain: "solana",
            solanaUrl: "https://holosol.xyz/s/<token>",
            credits: 20000,
          },
          explanation: "Verify an on-chain deposit and activate a Zero-SDK plain session URL across all 14 chains.",
        },
      ],
    ],
    schema: z.object({
      chain: z
        .string()
        .default("solana")
        .describe(`Chain where deposit tx landed (${HOLOSOL_CHAIN_SLUGS.join(", ")}, or alias like 4663)`),
      txSig: z
        .string()
        .optional()
        .describe("Solana base58 transaction signature (or EVM 0x tx hash)"),
      txHash: z
        .string()
        .optional()
        .describe("EVM 0x transaction hash (alias for txSig)"),
      persistSession: z
        .boolean()
        .default(true)
        .describe("Automatically attach the claimed session token to subsequent Holosol plugin RPC calls"),
    }),
    handler: async (agent, input) => {
      const result = await claimHolosolSession(withAgent(ctx, agent), {
        chain: input.chain,
        txHash: input.txHash,
        txSig: input.txSig,
        persistSession: input.persistSession,
      });
      return { status: "success", ...result };
    },
  };

  const rpcCallAction = {
    name: "HOLOSOL_RPC_CALL",
    similes: [
      "holosol json rpc",
      "holosol multichain rpc",
      "holosol evm rpc",
      "holosol 500k eth_getLogs",
      "query holosol 14 chains",
    ],
    description:
      "Execute any JSON-RPC 2.0 method on any of the 14 Holosol SuperRPC chains " +
      "(Solana Mainnet + Ethereum, Base, Arbitrum, Optimism, Polygon, Avalanche, BNB, Monad, Sei, X Layer, HyperEVM, Elysium, Robinhood 4663). " +
      "Supports 100x+ limits (10k gMA, 10k gSFA, 5M getBlocks, 500k eth_getLogs, 500-item batch).",
    examples: [
      [
        {
          input: {
            chain: "robinhood",
            method: "eth_chainId",
            params: [],
          },
          output: {
            status: "success",
            chain: "robinhood",
            result: "0x1237",
          },
          explanation: "Run a free eth_chainId probe on Robinhood Chain (4663) via Holosol.",
        },
      ],
    ],
    schema: z.object({
      chain: z
        .string()
        .default("solana")
        .describe(`Target Holosol chain (${HOLOSOL_CHAIN_SLUGS.join(", ")}, or alias like 4663)`),
      method: z.string().min(1).describe("JSON-RPC 2.0 method name (e.g. getSlot, eth_getLogs, eth_blockNumber)"),
      params: z.array(z.any()).default([]).describe("JSON-RPC 2.0 positional params array"),
      useSessionUrl: z
        .boolean()
        .default(true)
        .describe("Use Zero-SDK /s/<token> plain URL when a session token is active"),
    }),
    handler: async (agent, input) => {
      const result = await holosolRpcCall(withAgent(ctx, agent), {
        chain: input.chain,
        method: input.method,
        params: input.params,
        useSessionUrl: input.useSessionUrl,
      });
      return { status: "success", ...result };
    },
  };

  const getLogs500kAction = {
    name: "HOLOSOL_EVM_GET_LOGS_500K",
    similes: [
      "holosol eth_getLogs 500k",
      "fetch 500k blocks evm logs",
      "holosol evm logs",
    ],
    description:
      "Fetch up to 500,000 blocks of EVM logs in a single auto-split `eth_getLogs` call across all 13 Holosol EVM chains (including Robinhood Chain 4663).",
    examples: [
      [
        {
          input: {
            chain: "base",
            fromBlock: "0x1000000",
            toBlock: "0x107a120",
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          },
          output: {
            status: "success",
            chain: "base",
            result: [],
          },
          explanation: "Fetch 500k blocks of Base USDC logs in one Holosol SuperRPC call.",
        },
      ],
    ],
    schema: z.object({
      chain: z.string().min(1).describe("EVM chain slug (base, ethereum, arbitrum, optimism, polygon, avalanche, bnb, monad, sei, xlayer, hyperevm, elysium, robinhood/4663)"),
      fromBlock: z.string().describe("Start block hex or tag"),
      toBlock: z.string().describe("End block hex or tag"),
      address: z.string().optional().describe("Optional contract address filter"),
      topics: z.array(z.any()).optional().describe("Optional EVM log topic filters"),
    }),
    handler: async (agent, input) => {
      const filter = {
        fromBlock: input.fromBlock,
        toBlock: input.toBlock,
        ...(input.address ? { address: input.address } : {}),
        ...(input.topics ? { topics: input.topics } : {}),
      };
      const result = await holosolGetLogs500k(withAgent(ctx, agent), {
        chain: input.chain,
        filter,
      });
      return { status: "success", ...result };
    },
  };

  const getPricingAction = {
    name: "HOLOSOL_GET_PRICING",
    similes: ["holosol pricing", "holosol x402 rates", "holosol chains"],
    description:
      "Fetch live Holosol dynamic break-even pricing, 14-chain endpoints, and /x402/claim treasury addresses.",
    examples: [
      [
        {
          input: {},
          output: {
            status: "success",
            chainCount: 14,
            claimEndpoint: "https://holosol.xyz/x402/claim",
          },
          explanation: "Retrieve live Holosol pricing and 14-chain metadata.",
        },
      ],
    ],
    schema: z.object({}),
    handler: async (agent) => {
      const result = await holosolGetPricing(withAgent(ctx, agent));
      return { status: "success", ...result };
    },
  };

  const ftlIntentAction = {
    name: "FTL_LP_ZAP_INTENT",
    similes: [
      "ftl lp-zap",
      "ftl composer intent",
      "atomic solana lp zap",
      "compile atomic defi zap",
      "zap into solana lp",
    ],
    description:
      `Compile and mainnet-simulate ranked atomic lp-zap v4 (${FTL_LP_ZAP_PROGRAM_ID}, 1 bp fee, 37 Solana DEXs) ` +
      "plans from natural language via FTL POST /api/composer/intent. Does not broadcast unless execute=true.",
    examples: [
      [
        {
          input: {
            intent: "zap 1 SOL into SOL/USDC LP on Meteora",
            execute: false,
          },
          output: {
            status: "success",
            composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
            composerFeeBps: 1,
            programsConsidered: 37,
          },
          explanation: "Compile and simulate an atomic lp-zap plan on mainnet via FTL Composer.",
        },
      ],
    ],
    schema: z.object({
      intent: z.string().min(1).describe("Natural-language DeFi/LP intent (e.g. 'zap 1 SOL into SOL/USDC LP on Meteora')"),
      payer: z.string().optional().describe("Base58 Solana payer pubkey (defaults to agent.wallet.publicKey)"),
      execute: z
        .boolean()
        .default(false)
        .describe("If true and simulation.ok is true, sign/send via agent.wallet (default false: compile & simulate only)"),
      signOnly: z.boolean().optional().describe("If execute=true, sign without broadcasting"),
    }),
    handler: async (agent, input) => {
      const result = await ftlComposerIntent(withAgent(ctx, agent), {
        intent: input.intent,
        payer: input.payer,
        execute: input.execute,
        signOnly: input.signOnly,
      });
      return { status: "success", ...result };
    },
  };

  const ftlYoloAction = {
    name: "FTL_LP_ZAP_YOLO",
    similes: ["ftl composer yolo", "greedy atomic lp zap", "single-shot ftl lp-zap"],
    description:
      `Single-shot greedy atomic lp-zap v4 (${FTL_LP_ZAP_PROGRAM_ID}, 1 bp) route builder and mainnet simulator ` +
      "via FTL POST /api/composer/yolo.",
    examples: [
      [
        {
          input: {
            intent: "swap 0.5 SOL to USDC and zap into Orca Whirlpool",
            execute: false,
          },
          output: {
            status: "success",
            composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
            composerFeeBps: 1,
          },
          explanation: "Build and simulate a greedy single-shot atomic lp-zap transaction.",
        },
      ],
    ],
    schema: z.object({
      intent: z.string().min(1).describe("DeFi/LP intent string"),
      payer: z.string().optional().describe("Base58 Solana payer pubkey (defaults to agent.wallet.publicKey)"),
      execute: z.boolean().default(false).describe("If true and simulation passed, sign/send via agent.wallet"),
      signOnly: z.boolean().optional().describe("If execute=true, sign without broadcasting"),
    }),
    handler: async (agent, input) => {
      const result = await ftlComposerYolo(withAgent(ctx, agent), {
        intent: input.intent,
        payer: input.payer,
        execute: input.execute,
        signOnly: input.signOnly,
      });
      return { status: "success", ...result };
    },
  };

  const ftlBatchAction = {
    name: "FTL_LP_ZAP_BATCH",
    similes: ["ftl composer batch", "atomic multi-dex batch", "lp-zap tx batch"],
    description:
      `Atomically compose custom multi-DEX Solana instructions inside FTL lp-zap v4 (${FTL_LP_ZAP_PROGRAM_ID}, 1 bp) ` +
      "via POST /api/composer/tx/batch with client-side self-composition guard.",
    examples: [
      [
        {
          input: {
            instructions: [
              { programId: "11111111111111111111111111111111", accounts: [], data: "" },
            ],
            execute: false,
          },
          output: {
            status: "success",
            composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
            composerFeeBps: 1,
          },
          explanation: "Compose instructions atomically inside lp-zap v4.",
        },
      ],
    ],
    schema: z.object({
      payer: z.string().optional().describe("Base58 Solana payer pubkey (defaults to agent.wallet.publicKey)"),
      instructions: z
        .array(z.record(z.any()))
        .min(1)
        .max(32)
        .describe("Array of Solana instructions to compose atomically (cannot self-compose lp-zap ETZVHjJs...)"),
      minOutChecks: z.array(z.record(z.any())).optional().describe("Optional on-chain post-state delta assertions"),
      computeUnits: z.number().int().optional().describe("Optional compute unit budget"),
      priorityFeeMicroLamports: z.number().int().optional().describe("Optional priority fee in micro-lamports"),
      execute: z.boolean().default(false).describe("If true and simulation passed, sign/send via agent.wallet"),
      signOnly: z.boolean().optional().describe("If execute=true, sign without broadcasting"),
    }),
    handler: async (agent, input) => {
      const result = await ftlComposerBatch(withAgent(ctx, agent), {
        payer: input.payer,
        instructions: input.instructions,
        minOutChecks: input.minOutChecks,
        computeUnits: input.computeUnits,
        priorityFeeMicroLamports: input.priorityFeeMicroLamports,
        execute: input.execute,
        signOnly: input.signOnly,
      });
      return { status: "success", ...result };
    },
  };

  const ftlLearnAction = {
    name: "FTL_COMPOSER_LEARN",
    similes: ["ftl learn program", "introspect solana program idl", "ftl greedy research"],
    description:
      "Introspect any Solana program's Anchor IDL, instruction discriminators, and accounts via FTL POST /api/composer/learn/:programId.",
    examples: [
      [
        {
          input: { programId: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc" },
          output: {
            status: "success",
            recognizedAs: "orca",
            hasPublishedIdl: true,
          },
          explanation: "Learn Orca Whirlpool IDL and instruction layouts from FTL Composer.",
        },
      ],
    ],
    schema: z.object({
      programId: z.string().min(32).max(44).describe("Base58 Solana program ID to introspect"),
    }),
    handler: async (agent, input) => {
      const result = await ftlComposerLearn(withAgent(ctx, agent), input.programId);
      return { status: "success", ...result };
    },
  };

  const ftlVenuesAction = {
    name: "FTL_LIST_VENUES",
    similes: ["ftl 37 dexes", "list solana lp venues", "ftl composer info"],
    description:
      "List all 37 indexed Solana LP DEX venues and FTL v4.1.0 lp-zap Composer metadata (`ETZVHjJs...`, 1 bp).",
    examples: [
      [
        {
          input: {},
          output: {
            status: "success",
            count: 37,
            composerProgramId: FTL_LP_ZAP_PROGRAM_ID,
          },
          explanation: "Fetch the 37 indexed Solana DEX venues and Composer metadata from FTL.",
        },
      ],
    ],
    schema: z.object({
      includeComposerHealth: z.boolean().default(true).describe("Also include /api/composer/health metadata"),
      includeRecentFeed: z.boolean().default(false).describe("Also include recent FTL LP feed items"),
      feedLimit: z.number().int().min(1).max(50).default(10).describe("Number of feed items if includeRecentFeed=true"),
    }),
    handler: async (agent, input) => {
      const activeCtx = withAgent(ctx, agent);
      const venues = await ftlListVenues(activeCtx);
      const health = input.includeComposerHealth ? await getFtlComposerInfo(activeCtx) : null;
      const feed = input.includeRecentFeed ? await ftlGetFeed(activeCtx, { limit: input.feedLimit }) : null;
      return {
        status: "success",
        ...venues,
        composerProgramId: health?.programId ?? FTL_LP_ZAP_PROGRAM_ID,
        ...(health ? { composer: health } : {}),
        ...(feed ? { feed } : {}),
      };
    },
  };

  return [
    getMultipleAccountsAction,
    claimSessionAction,
    rpcCallAction,
    getLogs500kAction,
    getPricingAction,
    ftlIntentAction,
    ftlYoloAction,
    ftlBatchAction,
    ftlLearnAction,
    ftlVenuesAction,
  ];
}
