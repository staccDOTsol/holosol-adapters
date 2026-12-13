/**
 * Drop-in Anchor TypeScript provider (`createHolosolAnchorProvider`) supporting:
 *   - Zero-SDK `/s/<token>` plain session URLs (via `sessionToken`, `sessionUrl`, `Anchor.toml`, or `/x402/claim`)
 *   - Automatic x402 v2 402 payment signing (PayAI/Kobaru/Ultravioleta 0-SOL-gas USDC or SOL)
 *   - Seamless `@coral-xyz/anchor` (`AnchorProvider`) & `@solana/web3.js` (`Connection`) integration
 *   - Multi-chain companion access across all 14 Holosol SuperRPC chains (Solana + 13 EVM chains)
 */

import fs from "node:fs";
import { resolveAnchorEnv, writeAnchorTomlProvider } from "./anchor-toml.mjs";
import {
  HOLOSOL_RPC_URL,
  HOLOSOL_UPSTREAM_URL,
  HOLOSOL_WS_URL,
  buildHolosolSessionUrl,
  getHolosolRpcUrl,
  parseHolosolSessionUrl,
  resolveEvmChain,
} from "./chains.mjs";
import { base58Encode, loadSolanaKeypairFile, pubkeyToBytes } from "./solana-tx.mjs";
import { claimHolosolSession, createHolosolFetch, redactSecrets, resolveKeypairOption } from "./x402.mjs";

export const DEFAULT_ANCHOR_CONFIRM_OPTIONS = Object.freeze({
  commitment: "confirmed",
  preflightCommitment: "confirmed",
  skipPreflight: false,
});

function toPubkeyString(pubkey) {
  if (!pubkey) return null;
  if (typeof pubkey === "string") return pubkey;
  if (typeof pubkey.toBase58 === "function") return pubkey.toBase58();
  if (pubkey instanceof Uint8Array) return base58Encode(pubkey);
  return String(pubkey);
}

/**
 * Lightweight `@solana/web3.js`-compatible PublicKey shim for zero-dependency mode.
 */
export function createPublicKeyLike(pubkey) {
  const bytes = pubkeyToBytes(pubkey);
  const b58 = base58Encode(bytes);
  return Object.freeze({
    toBase58: () => b58,
    toString: () => b58,
    toBytes: () => new Uint8Array(bytes),
    toBuffer: () => Buffer.from(bytes),
    toJSON: () => b58,
    equals: (other) => toPubkeyString(other) === b58,
  });
}

/**
 * Wrap a `SolanaSignerKeypair` into an Anchor-compatible `Wallet` interface.
 */
export function createAnchorWalletFromKeypair(keypair) {
  const publicKey = createPublicKeyLike(keypair.publicKeyBytes);
  const signOne = async (tx) => {
    if (!tx) throw new Error("Transaction is required");
    if (typeof tx.partialSign === "function") {
      tx.partialSign(keypair);
      return tx;
    }
    if (typeof tx.sign === "function") {
      tx.sign([keypair]);
      return tx;
    }
    if (typeof tx.serializeMessage === "function") {
      const sig = keypair.sign(tx.serializeMessage());
      if (typeof tx.addSignature === "function") {
        tx.addSignature(publicKey, sig);
        return tx;
      }
      return Object.assign(tx, { signature: sig });
    }
    if (tx instanceof Uint8Array) {
      return { raw: tx, signature: keypair.sign(tx) };
    }
    return tx;
  };
  return {
    publicKey,
    payer: keypair,
    signTransaction: signOne,
    signAllTransactions: async (txs) => Promise.all(txs.map((t) => signOne(t))),
  };
}

/**
 * Build a `@solana/web3.js` `ConnectionConfig` wired with Holosol dual-mode `fetch`
 * (Zero-SDK `/s/<token>` + x402 v2 auto-payment).
 */
export function createHolosolConnectionConfig(opts = {}) {
  const holosolFetch = opts.fetch ?? createHolosolFetch(opts);
  const config = {
    commitment: opts.commitment ?? DEFAULT_ANCHOR_CONFIRM_OPTIONS.commitment,
    fetch: holosolFetch,
    ...(opts.wsEndpoint !== undefined ? { wsEndpoint: opts.wsEndpoint } : { wsEndpoint: HOLOSOL_WS_URL }),
    ...(opts.httpHeaders ? { httpHeaders: opts.httpHeaders } : {}),
    ...(opts.confirmTransactionInitialTimeout
      ? { confirmTransactionInitialTimeout: opts.confirmTransactionInitialTimeout }
      : {}),
  };
  return config;
}

/**
 * Zero-dependency Solana JSON-RPC Connection compatible with AnchorProvider operations.
 */
export class HolosolSolanaConnection {
  constructor(endpoint, config = {}) {
    this.rpcEndpoint = endpoint;
    this.commitment = typeof config === "string" ? config : config.commitment ?? "confirmed";
    this.wsEndpoint = typeof config === "object" && config.wsEndpoint ? config.wsEndpoint : HOLOSOL_WS_URL;
    this.httpHeaders = typeof config === "object" && config.httpHeaders ? { ...config.httpHeaders } : {};
    this._fetch = typeof config === "object" && typeof config.fetch === "function"
      ? config.fetch
      : globalThis.fetch.bind(globalThis);
    this._nextId = 1;
  }

  async rpcRequest(method, params = []) {
    const id = this._nextId++;
    const res = await this._fetch(this.rpcEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...this.httpHeaders,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.error) {
      const msg = redactSecrets(json?.error?.message ?? text ?? `HTTP ${res.status}`);
      const err = new Error(`Holosol Solana RPC error (${method}): ${msg}`);
      err.code = json?.error?.code ?? res.status;
      err.data = json?.error?.data;
      throw err;
    }
    return json.result;
  }

  async getHealth() {
    return this.rpcRequest("getHealth", []);
  }

  async getVersion() {
    return this.rpcRequest("getVersion", []);
  }

  async getSlot(commitment = this.commitment) {
    return this.rpcRequest("getSlot", [{ commitment }]);
  }

  async getBlockHeight(commitment = this.commitment) {
    return this.rpcRequest("getBlockHeight", [{ commitment }]);
  }

  async getBalance(pubkey, commitment = this.commitment) {
    const res = await this.rpcRequest("getBalance", [toPubkeyString(pubkey), { commitment }]);
    return typeof res === "number" ? res : res?.value ?? 0;
  }

  async getLatestBlockhash(commitment = this.commitment) {
    const res = await this.rpcRequest("getLatestBlockhash", [{ commitment }]);
    return res?.value ?? res;
  }

  async getAccountInfo(pubkey, commitment = this.commitment) {
    const res = await this.rpcRequest("getAccountInfo", [
      toPubkeyString(pubkey),
      { commitment, encoding: "base64" },
    ]);
    return res?.value ?? null;
  }

  /**
   * Uncapped on Holosol SuperRPC (up to 10,000 accounts vs 100 on standard RPCs).
   */
  async getMultipleAccountsInfo(pubkeys, commitment = this.commitment) {
    const keys = pubkeys.map(toPubkeyString);
    const res = await this.rpcRequest("getMultipleAccounts", [keys, { commitment, encoding: "base64" }]);
    return res?.value ?? [];
  }

  async getSignatureStatuses(signatures, config = { searchTransactionHistory: true }) {
    return this.rpcRequest("getSignatureStatuses", [signatures, config]);
  }

  async sendRawTransaction(rawTransaction, opts = {}) {
    const b64 = Buffer.from(rawTransaction).toString("base64");
    return this.rpcRequest("sendTransaction", [
      b64,
      {
        encoding: "base64",
        skipPreflight: Boolean(opts.skipPreflight),
        preflightCommitment: opts.preflightCommitment ?? this.commitment,
        ...(opts.maxRetries !== undefined ? { maxRetries: opts.maxRetries } : {}),
      },
    ]);
  }

  async confirmTransaction(strategy, commitment = this.commitment) {
    const signature = typeof strategy === "string" ? strategy : strategy?.signature;
    if (!signature) throw new Error("confirmTransaction requires a signature");
    const statusRes = await this.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const value = statusRes?.value?.[0] ?? null;
    return {
      context: statusRes?.context ?? { slot: 0 },
      value: { err: value?.err ?? null, confirmationStatus: value?.confirmationStatus ?? commitment },
    };
  }

  async simulateTransaction(tx, config = {}) {
    const raw = serializeTransactionBytes(tx);
    const b64 = Buffer.from(raw).toString("base64");
    return this.rpcRequest("simulateTransaction", [
      b64,
      {
        encoding: "base64",
        commitment: config.commitment ?? this.commitment,
        sigVerify: Boolean(config.sigVerify),
      },
    ]);
  }
}

function serializeTransactionBytes(tx) {
  if (tx instanceof Uint8Array) return tx;
  if (typeof tx?.serialize === "function") return tx.serialize();
  if (tx?.raw instanceof Uint8Array) return tx.raw;
  throw new Error("Transaction must be a Uint8Array or expose .serialize()");
}

function resolveProviderEndpoint(opts) {
  const baseUrl = opts.baseUrl ?? HOLOSOL_UPSTREAM_URL;
  if (opts.sessionUrl) {
    const parsed = parseHolosolSessionUrl(opts.sessionUrl);
    if (!parsed) throw new Error("Invalid sessionUrl: expected https://holosol.xyz/s/<token>");
    if (parsed.family !== "solana") {
      throw new Error("Solana AnchorProvider requires a Solana /s/<token> URL, not an EVM chain URL");
    }
    return { endpoint: parsed.url, sessionToken: parsed.token, mode: "zero-sdk-session", source: "opts.sessionUrl" };
  }
  if (opts.sessionToken) {
    const url = buildHolosolSessionUrl(opts.sessionToken, "solana", baseUrl);
    return { endpoint: url, sessionToken: opts.sessionToken, mode: "zero-sdk-session", source: "opts.sessionToken" };
  }
  if (opts.rpcUrl || opts.endpoint) {
    const url = String(opts.rpcUrl ?? opts.endpoint).trim();
    const parsed = parseHolosolSessionUrl(url);
    return {
      endpoint: url,
      sessionToken: parsed?.token ?? null,
      mode: parsed ? "zero-sdk-session" : "x402-v2",
      source: "opts.rpcUrl",
    };
  }
  if (opts.useEnv !== false) {
    const envResolved = resolveAnchorEnv({
      env: opts.env ?? process.env,
      anchorTomlPath: opts.anchorTomlPath ?? null,
      cwd: opts.cwd ?? process.cwd(),
      baseUrl,
    });
    return {
      endpoint: envResolved.rpcUrl,
      sessionToken: envResolved.sessionToken,
      mode: envResolved.mode,
      source: envResolved.source,
      walletPathFromEnv: envResolved.expandedWalletPath,
    };
  }
  return {
    endpoint: getHolosolRpcUrl("solana", baseUrl),
    sessionToken: null,
    mode: "x402-v2",
    source: "default",
  };
}

function attachHolosolHelpers(provider, { endpoint, mode, source, holosolFetch, baseUrl, connection }) {
  const holosol = {
    mode,
    source,
    endpoint,
    safeEndpoint: redactSecrets(endpoint),
    fetch: holosolFetch,
    getSessionTokenPresent: () => holosolFetch.getSessionTokenPresent(),
    getCreditsRemaining: () => holosolFetch.getCreditsRemaining(),
    getTrialRemaining: () => holosolFetch.getTrialRemaining(),
    getLastMode: () => holosolFetch.getLastMode(),
    hasX402Signer: () => holosolFetch.hasX402Signer(),
    /**
     * Resolve the active RPC URL for any of the 14 Holosol chains (Solana + 13 EVM chains).
     * Uses `/s/<token>` (or `/s/<token>/evm/<chain>`) whenever a session token is active;
     * otherwise returns the direct x402 v2 endpoint (`/rpc` or `/evm/<chain>`).
     */
    getRpcUrl: (chain = "solana") => {
      const sessionUrl = holosolFetch.getSessionUrl(chain, baseUrl);
      if (sessionUrl) return sessionUrl;
      return getHolosolRpcUrl(chain, baseUrl);
    },
    /**
     * Send a JSON-RPC call to any of the 13 EVM chains using the exact same Holosol session or x402 v2 payer.
     */
    createEvmRpcClient: (chain) => {
      const resolved = resolveEvmChain(chain);
      if (!resolved) throw new Error(`Unknown Holosol EVM chain '${chain}'`);
      let nextId = 1;
      return {
        chain: resolved,
        getUrl: () => holosol.getRpcUrl(resolved.slug),
        request: async (method, params = []) => {
          const url = holosol.getRpcUrl(resolved.slug);
          const res = await holosolFetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
          });
          const json = await res.json();
          if (!res.ok || json?.error) {
            const err = new Error(redactSecrets(json?.error?.message ?? `HTTP ${res.status}`));
            err.code = json?.error?.code ?? res.status;
            throw err;
          }
          return json.result;
        },
      };
    },
    /**
     * Claim a Zero-SDK `/s/<token>` session on any of the 14 chains and hot-activate it on this provider.
     */
    claimSession: async (claimOpts) => {
      const res = await claimHolosolSession({
        baseUrl,
        fetchFn: holosolFetch,
        ...claimOpts,
      });
      holosolFetch.setSessionToken(res.token);
      if (connection && typeof connection === "object" && "rpcEndpoint" in connection) {
        try {
          connection.rpcEndpoint = res.solanaUrl;
        } catch {
          // ignore read-only rpcEndpoint on third-party Connection
        }
      }
      holosol.mode = "zero-sdk-session";
      holosol.endpoint = res.solanaUrl;
      holosol.safeEndpoint = redactSecrets(res.solanaUrl);
      return res;
    },
  };

  Object.defineProperty(provider, "holosol", {
    value: holosol,
    enumerable: true,
    configurable: true,
  });
  return provider;
}

/**
 * Drop-in Anchor TypeScript provider factory (`createHolosolAnchorProvider`).
 *
 * Works with:
 *   1. Zero-SDK plain session URLs (`sessionToken` / `sessionUrl` / `Anchor.toml` `/s/<token>`)
 *   2. Automatic x402 v2 payment signing (`keypairPath` / `secretKey` / `payerKeypair` / `wallet.payer` / `payHandler`)
 *   3. Official `@coral-xyz/anchor` `AnchorProvider` & `@solana/web3.js` `Connection` (pass `AnchorProviderClass`/`ConnectionClass`
 *      or call `createHolosolAnchorProviderAsync` for automatic peer-dependency detection), OR standalone zero-dep mode.
 */
export function createHolosolAnchorProvider(opts = {}) {
  const baseUrl = opts.baseUrl ?? HOLOSOL_UPSTREAM_URL;
  const resolved = resolveProviderEndpoint(opts);

  let walletKeypair = resolveKeypairOption(opts);
  if (
    !walletKeypair &&
    !opts.wallet &&
    opts.loadWalletFromEnv !== false &&
    resolved.walletPathFromEnv &&
    fs.existsSync(resolved.walletPathFromEnv)
  ) {
    walletKeypair = loadSolanaKeypairFile(resolved.walletPathFromEnv);
  }

  const wallet = opts.wallet ?? (walletKeypair ? createAnchorWalletFromKeypair(walletKeypair) : null);
  const holosolFetch = createHolosolFetch({
    ...opts,
    sessionToken: opts.sessionToken ?? resolved.sessionToken ?? undefined,
    sessionUrl: opts.sessionUrl ?? (resolved.mode === "zero-sdk-session" ? resolved.endpoint : undefined),
    payerKeypair: opts.payerKeypair ?? opts.x402Keypair ?? walletKeypair ?? undefined,
    wallet: opts.wallet,
  });

  const confirmOpts = {
    ...DEFAULT_ANCHOR_CONFIRM_OPTIONS,
    ...(opts.confirmOptions ?? {}),
    ...(opts.commitment ? { commitment: opts.commitment } : {}),
    ...(opts.preflightCommitment ? { preflightCommitment: opts.preflightCommitment } : {}),
    ...(opts.skipPreflight !== undefined ? { skipPreflight: opts.skipPreflight } : {}),
  };

  const connectionConfig = createHolosolConnectionConfig({
    ...opts,
    commitment: confirmOpts.commitment,
    fetch: holosolFetch,
  });

  const connection = opts.connection
    ? opts.connection
    : opts.ConnectionClass
      ? new opts.ConnectionClass(resolved.endpoint, connectionConfig)
      : new HolosolSolanaConnection(resolved.endpoint, connectionConfig);

  if (opts.AnchorProviderClass) {
    const anchorProvider = new opts.AnchorProviderClass(connection, wallet, confirmOpts);
    return attachHolosolHelpers(anchorProvider, {
      endpoint: resolved.endpoint,
      mode: resolved.mode,
      source: resolved.source,
      holosolFetch,
      baseUrl,
      connection,
    });
  }

  const provider = {
    connection,
    wallet,
    get publicKey() {
      return wallet?.publicKey ?? null;
    },
    opts: confirmOpts,

    async sendAndConfirm(tx, signers = [], sendOpts = {}) {
      if (!wallet) throw new Error("HolosolAnchorProvider.sendAndConfirm requires a wallet");
      const mergedOpts = { ...confirmOpts, ...sendOpts };
      if (!tx.recentBlockhash && typeof tx === "object" && !(tx instanceof Uint8Array)) {
        const latest = await connection.getLatestBlockhash(mergedOpts.preflightCommitment ?? mergedOpts.commitment);
        tx.recentBlockhash = latest.blockhash;
        if (!tx.feePayer && wallet.publicKey) tx.feePayer = wallet.publicKey;
      }
      if (signers.length > 0 && typeof tx.partialSign === "function") {
        tx.partialSign(...signers);
      }
      const signedTx = await wallet.signTransaction(tx);
      const raw = serializeTransactionBytes(signedTx);
      const signature = await connection.sendRawTransaction(raw, mergedOpts);
      await connection.confirmTransaction(signature, mergedOpts.commitment);
      return signature;
    },

    async sendAll(txWithSigners, sendOpts = {}) {
      if (!wallet) throw new Error("HolosolAnchorProvider.sendAll requires a wallet");
      const mergedOpts = { ...confirmOpts, ...sendOpts };
      const latest = await connection.getLatestBlockhash(mergedOpts.preflightCommitment ?? mergedOpts.commitment);
      const prepared = txWithSigners.map(({ tx, signers = [] }) => {
        if (!tx.recentBlockhash && typeof tx === "object" && !(tx instanceof Uint8Array)) {
          tx.recentBlockhash = latest.blockhash;
          if (!tx.feePayer && wallet.publicKey) tx.feePayer = wallet.publicKey;
        }
        if (signers.length > 0 && typeof tx.partialSign === "function") {
          tx.partialSign(...signers);
        }
        return tx;
      });
      const signedTxs = await wallet.signAllTransactions(prepared);
      const sigs = [];
      for (const signedTx of signedTxs) {
        const sig = await connection.sendRawTransaction(serializeTransactionBytes(signedTx), mergedOpts);
        await connection.confirmTransaction(sig, mergedOpts.commitment);
        sigs.push(sig);
      }
      return sigs;
    },

    async simulate(tx, signers = [], commitment = confirmOpts.commitment) {
      if (signers.length > 0 && typeof tx.partialSign === "function") {
        tx.partialSign(...signers);
      }
      const signedTx = wallet ? await wallet.signTransaction(tx) : tx;
      return connection.simulateTransaction(signedTx, { commitment });
    },
  };

  return attachHolosolHelpers(provider, {
    endpoint: resolved.endpoint,
    mode: resolved.mode,
    source: resolved.source,
    holosolFetch,
    baseUrl,
    connection,
  });
}

/**
 * Async variant that automatically imports peer dependencies `@coral-xyz/anchor` and `@solana/web3.js`
 * when installed, returning a native `AnchorProvider` instance wired with Holosol SuperRPC.
 */
export async function createHolosolAnchorProviderAsync(opts = {}) {
  let AnchorProviderClass = opts.AnchorProviderClass;
  let ConnectionClass = opts.ConnectionClass;

  if (opts.autoImportAnchor !== false) {
    if (!ConnectionClass && !opts.connection) {
      try {
        const web3 = await import("@solana/web3.js");
        ConnectionClass = web3.Connection;
      } catch {
        // Optional peer not installed; use built-in HolosolSolanaConnection
      }
    }
    if (!AnchorProviderClass) {
      try {
        const anchor = await import("@coral-xyz/anchor");
        AnchorProviderClass = anchor.AnchorProvider;
      } catch {
        // Optional peer not installed; use built-in Anchor-compatible provider
      }
    }
  }

  return createHolosolAnchorProvider({
    ...opts,
    AnchorProviderClass,
    ConnectionClass,
  });
}

/**
 * Create a Holosol AnchorProvider directly from an `Anchor.toml` file.
 */
export function createHolosolAnchorProviderFromToml(anchorTomlPath = "Anchor.toml", opts = {}) {
  return createHolosolAnchorProvider({
    ...opts,
    anchorTomlPath,
    useEnv: true,
  });
}

/**
 * One-call Zero-SDK onboarding: claim a `/s/<token>` session from any of the 14 chains,
 * optionally patch `Anchor.toml`, and return an immediately usable Anchor provider.
 */
export async function claimAndCreateHolosolAnchorProvider({
  chain = "solana",
  txSig,
  txHash,
  writeAnchorTomlPath = null,
  tomlWallet,
  ...providerOpts
} = {}) {
  const claim = await claimHolosolSession({
    chain,
    txSig,
    txHash,
    baseUrl: providerOpts.baseUrl ?? HOLOSOL_UPSTREAM_URL,
    fetchFn: providerOpts.baseFetch ?? globalThis.fetch,
  });

  let toml = null;
  if (writeAnchorTomlPath) {
    toml = writeAnchorTomlProvider(writeAnchorTomlPath, {
      sessionUrl: claim.solanaUrl,
      ...(tomlWallet ? { wallet: tomlWallet } : {}),
    });
  }

  const provider = createHolosolAnchorProvider({
    ...providerOpts,
    sessionUrl: claim.solanaUrl,
    sessionToken: claim.token,
  });

  return { provider, claim, toml };
}
