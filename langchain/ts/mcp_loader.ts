import {
  DEFAULT_HOLOSOL_BASE_URL,
  DEFAULT_HOLOSOL_MCP_URL,
  normalizeBaseUrl,
} from "./chains.ts";
import {
  HolosolLangChainToolBase,
  type JsonSchemaObject,
  type LangChainRunnableConfig,
} from "./tool_base.ts";

export interface McpToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: JsonSchemaObject;
}

export interface HolosolMcpLoaderOptions {
  mcpUrl?: string;
  baseUrl?: string;
  protocolVersion?: string;
  clientName?: string;
  clientVersion?: string;
  fetchImpl?: typeof fetch;
  userAgent?: string;
  headers?: Record<string, string>;
}

interface JsonRpcEnvelope {
  jsonrpc?: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string; data?: unknown };
}

function parseMcpHttpBody(contentType: string | null, rawText: string): JsonRpcEnvelope {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("text/event-stream") || rawText.trimStart().startsWith("data:")) {
    const lines = rawText.split(/\r?\n/);
    let lastJson: JsonRpcEnvelope | null = null;
    for (const line of lines) {
      if (line.startsWith("data:")) {
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          lastJson = JSON.parse(payload) as JsonRpcEnvelope;
        } catch {
          // Ignore non-JSON SSE control frames.
        }
      }
    }
    if (lastJson) {
      return lastJson;
    }
    throw new Error("MCP streamable-http SSE response contained no JSON-RPC payload.");
  }
  return JSON.parse(rawText) as JsonRpcEnvelope;
}

function normalizeSchema(raw?: JsonSchemaObject): JsonSchemaObject {
  if (raw && raw.type === "object" && raw.properties && typeof raw.properties === "object") {
    return raw;
  }
  return {
    type: "object",
    properties: {},
    additionalProperties: true,
  };
}

export class HolosolMcpTool extends HolosolLangChainToolBase<Record<string, unknown>> {
  readonly name: string;
  readonly description: string;
  readonly schema: JsonSchemaObject;
  private readonly loader: HolosolMcpLoader;

  constructor(descriptor: McpToolDescriptor, loader: HolosolMcpLoader) {
    super();
    this.name = descriptor.name;
    this.description =
      descriptor.description ?? `Holosol MCP tool "${descriptor.name}" via ${loader.mcpUrl}.`;
    this.schema = normalizeSchema(descriptor.inputSchema);
    this.loader = loader;
  }

  protected async _call(
    input: Record<string, unknown>,
    _config?: LangChainRunnableConfig,
  ): Promise<string> {
    const result = await this.loader.callTool(this.name, input ?? {});
    return typeof result === "string" ? result : JSON.stringify(result);
  }
}

export class HolosolMcpLoader {
  readonly mcpUrl: string;
  private readonly manifestUrl: string;
  private readonly protocolVersion: string;
  private readonly clientName: string;
  private readonly clientVersion: string;
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;
  private readonly extraHeaders: Record<string, string>;
  private rpcId = 0;
  private initialized = false;
  private mcpSessionId?: string;
  private serverInfo?: Record<string, unknown>;

  constructor(opts: HolosolMcpLoaderOptions = {}) {
    const base = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_HOLOSOL_BASE_URL);
    this.mcpUrl = opts.mcpUrl ?? (opts.baseUrl ? `${base}/mcp` : DEFAULT_HOLOSOL_MCP_URL);
    this.manifestUrl = `${base}/.well-known/mcp.json`;
    this.protocolVersion = opts.protocolVersion ?? "2025-03-26";
    this.clientName = opts.clientName ?? "holosol-langchain-ts";
    this.clientVersion = opts.clientVersion ?? "0.1.0";
    this.fetchFn = opts.fetchImpl ?? globalThis.fetch;
    this.userAgent = opts.userAgent ?? "holosol-langchain-ts/0.1.0";
    this.extraHeaders = opts.headers ?? {};
  }

  getServerInfo(): Record<string, unknown> | undefined {
    return this.serverInfo;
  }

  private async postJsonRpc(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    this.rpcId += 1;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": this.userAgent,
      ...this.extraHeaders,
    };
    if (this.mcpSessionId) {
      headers["Mcp-Session-Id"] = this.mcpSessionId;
    }

    const res = await this.fetchFn(this.mcpUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: this.rpcId,
        method,
        params,
      }),
    });

    const sid = res.headers.get("mcp-session-id");
    if (sid) {
      this.mcpSessionId = sid;
    }

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`Holosol MCP HTTP ${res.status} on ${method}: ${rawText.slice(0, 300)}`);
    }

    const envelope = parseMcpHttpBody(res.headers.get("content-type"), rawText);
    if (envelope.error) {
      throw new Error(
        `Holosol MCP JSON-RPC error ${envelope.error.code ?? -1}: ${envelope.error.message ?? "Unknown error"}`,
      );
    }
    return envelope.result ?? {};
  }

  async initialize(): Promise<Record<string, unknown>> {
    const result = await this.postJsonRpc("initialize", {
      protocolVersion: this.protocolVersion,
      capabilities: {},
      clientInfo: {
        name: this.clientName,
        version: this.clientVersion,
      },
    });
    this.initialized = true;
    this.serverInfo =
      result.serverInfo && typeof result.serverInfo === "object"
        ? (result.serverInfo as Record<string, unknown>)
        : undefined;
    return result;
  }

  async listToolDescriptors(): Promise<McpToolDescriptor[]> {
    if (!this.initialized) {
      await this.initialize();
    }
    const result = await this.postJsonRpc("tools/list", {});
    const tools = result.tools;
    if (!Array.isArray(tools)) {
      return [];
    }
    return tools as McpToolDescriptor[];
  }

  async fetchManifest(): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(this.manifestUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": this.userAgent,
        ...this.extraHeaders,
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch MCP manifest (${res.status}) from ${this.manifestUrl}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.initialized) {
      await this.initialize();
    }
    const result = await this.postJsonRpc("tools/call", {
      name,
      arguments: args,
    });
    const content = result.content;
    if (Array.isArray(content) && content.length > 0) {
      const texts = content
        .filter(
          (item): item is { type?: string; text?: string } =>
            Boolean(item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string"),
        )
        .map((item) => item.text!);
      if (texts.length === 1) {
        return texts[0];
      }
      if (texts.length > 1) {
        return texts.join("\n");
      }
    }
    return result;
  }

  async loadTools(opts: { filter?: readonly string[] } = {}): Promise<HolosolMcpTool[]> {
    const descriptors = await this.listToolDescriptors();
    const allow = opts.filter ? new Set(opts.filter) : null;
    return descriptors
      .filter((d) => !allow || allow.has(d.name))
      .map((d) => new HolosolMcpTool(d, this));
  }
}
