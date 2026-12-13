export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, Record<string, unknown>>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

export interface LangChainToolCallInput {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
  type?: "tool_call";
}

export interface LangChainRunnableConfig {
  tags?: string[];
  metadata?: Record<string, unknown>;
  runName?: string;
  signal?: AbortSignal;
}

export interface OpenAIToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: JsonSchemaObject;
  };
}

export abstract class HolosolLangChainToolBase<TInput extends Record<string, unknown>> {
  readonly lc_namespace: readonly string[] = ["langchain_core", "tools"];
  readonly lc_serializable = true;
  readonly returnDirect = false;

  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly schema: JsonSchemaObject;

  protected abstract _call(input: TInput, config?: LangChainRunnableConfig): Promise<string>;

  protected normalizeInput(raw: TInput | string | LangChainToolCallInput): TInput {
    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as TInput;
        }
      } catch {
        throw new Error(`Tool "${this.name}" expected a JSON object input.`);
      }
    }
    if (
      raw &&
      typeof raw === "object" &&
      "args" in raw &&
      raw.args &&
      typeof raw.args === "object" &&
      (raw.type === "tool_call" || "id" in raw)
    ) {
      return raw.args as TInput;
    }
    return raw as TInput;
  }

  async invoke(
    input: TInput | string | LangChainToolCallInput,
    config?: LangChainRunnableConfig,
  ): Promise<string> {
    const normalized = this.normalizeInput(input);
    return this._call(normalized, config);
  }

  async call(
    input: TInput | string | LangChainToolCallInput,
    config?: LangChainRunnableConfig,
  ): Promise<string> {
    return this.invoke(input, config);
  }

  async batch(
    inputs: readonly (TInput | string | LangChainToolCallInput)[],
    config?: LangChainRunnableConfig,
  ): Promise<string[]> {
    return Promise.all(inputs.map((item) => this.invoke(item, config)));
  }

  toOpenAITool(): OpenAIToolDefinition {
    return {
      type: "function",
      function: {
        name: this.name,
        description: this.description,
        parameters: this.schema,
      },
    };
  }

  /**
   * Adapts this tool directly into a `@langchain/core/tools` DynamicStructuredTool
   * when the caller passes the DynamicStructuredTool constructor (or `tool` helper).
   */
  toLangChainTool<TResult = unknown>(
    DynamicStructuredToolCtor: new (fields: {
      name: string;
      description: string;
      schema: JsonSchemaObject;
      func: (input: TInput, runManager?: unknown, config?: LangChainRunnableConfig) => Promise<string>;
    }) => TResult,
  ): TResult {
    return new DynamicStructuredToolCtor({
      name: this.name,
      description: this.description,
      schema: this.schema,
      func: async (input, _runManager, config) => this._call(input, config),
    });
  }
}

/**
 * Lightweight LangGraph-compatible ToolNode dispatcher that executes tool calls
 * emitted by an LLM message (`{ tool_calls: [{ id, name, args }] }`) and returns
 * `{ messages: [{ role: "tool", tool_call_id, name, content }] }`.
 */
export function createHolosolToolNode(
  tools: readonly HolosolLangChainToolBase<Record<string, unknown>>[],
) {
  const byName = new Map(tools.map((t) => [t.name, t]));

  return async function holosolToolNode(
    state: {
      messages: Array<{
        role?: string;
        content?: unknown;
        tool_calls?: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
      }>;
    },
    config?: LangChainRunnableConfig,
  ) {
    const last = state.messages[state.messages.length - 1];
    const toolCalls = last?.tool_calls ?? [];
    const results = await Promise.all(
      toolCalls.map(async (tc) => {
        const tool = byName.get(tc.name);
        if (!tool) {
          return {
            role: "tool" as const,
            tool_call_id: tc.id ?? tc.name,
            name: tc.name,
            content: JSON.stringify({ ok: false, error: `Unknown tool: ${tc.name}` }),
          };
        }
        try {
          const content = await tool.invoke(tc.args, config);
          return {
            role: "tool" as const,
            tool_call_id: tc.id ?? tc.name,
            name: tc.name,
            content,
          };
        } catch (err) {
          return {
            role: "tool" as const,
            tool_call_id: tc.id ?? tc.name,
            name: tc.name,
            content: JSON.stringify({
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            }),
          };
        }
      }),
    );
    return { messages: results };
  };
}
