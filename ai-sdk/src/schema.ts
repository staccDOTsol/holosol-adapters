export interface JsonSchemaProperty {
  type?: "string" | "number" | "integer" | "boolean" | "array" | "object" | Array<string>;
  description?: string;
  enum?: readonly (string | number | boolean)[];
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties?: boolean;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  default?: unknown;
}

export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties: false;
}

export type ValidationResult<T> =
  | { success: true; value: T }
  | { success: false; error: Error };

export const VERCEL_AI_SCHEMA_SYMBOL = Symbol.for("vercel.ai.schema");

/**
 * Zero-dependency schema object natively recognized by:
 *   - Vercel AI SDK v4 (`parameters`) and v5/v6/v7 (`inputSchema`) via `Symbol.for('vercel.ai.schema')`
 *   - Standard JSON Schema consumers (OpenAI Agents SDK, OpenAI Function Calling, MCP)
 */
export interface HolosolToolSchema<T> {
  readonly [VERCEL_AI_SCHEMA_SYMBOL]: true;
  readonly _type: T;
  readonly jsonSchema: JsonSchemaObject;
  validate(value: unknown): ValidationResult<T>;
}

export function createToolSchema<T>(
  jsonSchema: JsonSchemaObject,
  customValidator?: (value: Record<string, unknown>) => string | null,
): HolosolToolSchema<T> {
  return {
    [VERCEL_AI_SCHEMA_SYMBOL]: true,
    _type: undefined as unknown as T,
    jsonSchema,
    validate(value: unknown): ValidationResult<T> {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return {
          success: false,
          error: new Error("Tool input must be a JSON object."),
        };
      }
      const record = value as Record<string, unknown>;

      for (const req of jsonSchema.required ?? []) {
        if (record[req] === undefined || record[req] === null) {
          return {
            success: false,
            error: new Error(`Missing required parameter "${req}".`),
          };
        }
      }

      for (const [key, val] of Object.entries(record)) {
        if (val === undefined) continue;
        const prop = jsonSchema.properties[key];
        if (!prop) {
          if (jsonSchema.additionalProperties === false) {
            return {
              success: false,
              error: new Error(`Unknown parameter "${key}".`),
            };
          }
          continue;
        }
        const err = validateProperty(key, val, prop);
        if (err) {
          return { success: false, error: new Error(err) };
        }
      }

      if (customValidator) {
        const customErr = customValidator(record);
        if (customErr) {
          return { success: false, error: new Error(customErr) };
        }
      }

      return { success: true, value: record as T };
    },
  };
}

function validateProperty(
  name: string,
  val: unknown,
  schema: JsonSchemaProperty,
): string | null {
  if (schema.enum && !schema.enum.includes(val as string | number | boolean)) {
    return `Parameter "${name}" must be one of: ${schema.enum.join(", ")}.`;
  }

  if (!schema.type) return null;
  const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];

  const matches = allowed.some((t) => {
    switch (t) {
      case "string":
        return typeof val === "string";
      case "number":
        return typeof val === "number" && Number.isFinite(val);
      case "integer":
        return typeof val === "number" && Number.isInteger(val);
      case "boolean":
        return typeof val === "boolean";
      case "array":
        return Array.isArray(val);
      case "object":
        return typeof val === "object" && val !== null && !Array.isArray(val);
      default:
        return true;
    }
  });

  if (!matches) {
    return `Parameter "${name}" must be of type ${allowed.join(" | ")}.`;
  }

  if (typeof val === "number") {
    if (schema.minimum !== undefined && val < schema.minimum) {
      return `Parameter "${name}" must be >= ${schema.minimum}.`;
    }
    if (schema.maximum !== undefined && val > schema.maximum) {
      return `Parameter "${name}" must be <= ${schema.maximum}.`;
    }
  }

  if (Array.isArray(val)) {
    if (schema.minItems !== undefined && val.length < schema.minItems) {
      return `Parameter "${name}" must contain at least ${schema.minItems} item(s).`;
    }
    if (schema.maxItems !== undefined && val.length > schema.maxItems) {
      return `Parameter "${name}" must contain at most ${schema.maxItems} item(s).`;
    }
  }

  return null;
}
