/**
 * Zod-compatible schema builder.
 *
 * When `zod` is installed in the consuming `solana-agent-kit` project (or passed
 * explicitly via `createSchemaBuilder(z)`), genuine `z.ZodType` objects are returned
 * so Vercel AI SDK (`createVercelAITools`) and LangChain (`createLangchainTools`)
 * introspect them natively.
 *
 * When running standalone with zero installed dependencies (e.g. `node --test`),
 * a lightweight Zod-compatible validator implementing `.parse()`, `.safeParse()`,
 * `.optional()`, `.default()`, `.describe()`, `_def`, `shape`, and `.toJsonSchema()`
 * is used, throwing errors with `.errors` matching `solana-agent-kit`'s `executeAction()`.
 */

let detectedZod = null;
try {
  const mod = await import("zod");
  detectedZod = mod?.z ?? mod?.default ?? null;
} catch {
  detectedZod = null;
}

export class ValidationError extends Error {
  constructor(errors) {
    const summary = errors.map((e) => `${e.path.join(".") || "input"}: ${e.message}`).join("; ");
    super(`Validation error: ${summary}`);
    this.name = "ZodError";
    this.errors = errors;
    this.issues = errors;
  }
}

class LiteSchema {
  constructor(spec) {
    this._spec = spec;
    this._def = {
      typeName: spec.typeName,
      description: spec.description,
    };
    if (spec.shape) {
      this.shape = spec.shape;
    }
  }

  describe(description) {
    return new LiteSchema({ ...this._spec, description });
  }

  optional() {
    return new LiteSchema({ ...this._spec, optional: true });
  }

  default(defaultValue) {
    return new LiteSchema({ ...this._spec, optional: true, hasDefault: true, defaultValue });
  }

  min(n) {
    return new LiteSchema({ ...this._spec, min: n });
  }

  max(n) {
    return new LiteSchema({ ...this._spec, max: n });
  }

  int() {
    return new LiteSchema({ ...this._spec, integer: true });
  }

  _validate(value, path) {
    const s = this._spec;
    if (value === undefined) {
      if (s.hasDefault) {
        const v = typeof s.defaultValue === "function" ? s.defaultValue() : s.defaultValue;
        return { ok: true, data: v };
      }
      if (s.optional) return { ok: true, data: undefined };
      return { ok: false, errors: [{ path, message: "Required" }] };
    }

    switch (s.kind) {
      case "string": {
        if (typeof value !== "string") {
          return { ok: false, errors: [{ path, message: `Expected string, received ${typeof value}` }] };
        }
        if (s.min !== undefined && value.length < s.min) {
          return { ok: false, errors: [{ path, message: `String must contain at least ${s.min} character(s)` }] };
        }
        if (s.max !== undefined && value.length > s.max) {
          return { ok: false, errors: [{ path, message: `String must contain at most ${s.max} character(s)` }] };
        }
        return { ok: true, data: value };
      }
      case "number": {
        if (typeof value !== "number" || Number.isNaN(value)) {
          return { ok: false, errors: [{ path, message: `Expected number, received ${typeof value}` }] };
        }
        if (s.integer && !Number.isInteger(value)) {
          return { ok: false, errors: [{ path, message: "Expected integer" }] };
        }
        if (s.min !== undefined && value < s.min) {
          return { ok: false, errors: [{ path, message: `Number must be >= ${s.min}` }] };
        }
        if (s.max !== undefined && value > s.max) {
          return { ok: false, errors: [{ path, message: `Number must be <= ${s.max}` }] };
        }
        return { ok: true, data: value };
      }
      case "boolean": {
        if (typeof value !== "boolean") {
          return { ok: false, errors: [{ path, message: `Expected boolean, received ${typeof value}` }] };
        }
        return { ok: true, data: value };
      }
      case "enum": {
        if (!s.values.includes(value)) {
          return {
            ok: false,
            errors: [{ path, message: `Invalid enum value. Expected ${s.values.join(" | ")}` }],
          };
        }
        return { ok: true, data: value };
      }
      case "array": {
        if (!Array.isArray(value)) {
          return { ok: false, errors: [{ path, message: `Expected array, received ${typeof value}` }] };
        }
        if (s.min !== undefined && value.length < s.min) {
          return { ok: false, errors: [{ path, message: `Array must contain at least ${s.min} item(s)` }] };
        }
        if (s.max !== undefined && value.length > s.max) {
          return { ok: false, errors: [{ path, message: `Array must contain at most ${s.max} item(s)` }] };
        }
        const out = [];
        const errs = [];
        for (let i = 0; i < value.length; i++) {
          const r = s.item._validate(value[i], [...path, i]);
          if (r.ok) out.push(r.data);
          else errs.push(...r.errors);
        }
        return errs.length ? { ok: false, errors: errs } : { ok: true, data: out };
      }
      case "record": {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          return { ok: false, errors: [{ path, message: "Expected object" }] };
        }
        return { ok: true, data: { ...value } };
      }
      case "any": {
        return { ok: true, data: value };
      }
      case "object": {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          return { ok: false, errors: [{ path, message: "Expected object" }] };
        }
        const out = {};
        const errs = [];
        for (const [key, fieldSchema] of Object.entries(s.shape)) {
          const r = fieldSchema._validate(value[key], [...path, key]);
          if (r.ok) {
            if (r.data !== undefined) out[key] = r.data;
          } else {
            errs.push(...r.errors);
          }
        }
        return errs.length ? { ok: false, errors: errs } : { ok: true, data: out };
      }
      default:
        return { ok: true, data: value };
    }
  }

  safeParse(value) {
    const r = this._validate(value, []);
    if (r.ok) return { success: true, data: r.data };
    return { success: false, error: new ValidationError(r.errors) };
  }

  parse(value) {
    const r = this.safeParse(value);
    if (!r.success) throw r.error;
    return r.data;
  }

  toJsonSchema() {
    const s = this._spec;
    const base = {};
    if (s.description) base.description = s.description;
    if (s.kind === "string") return { ...base, type: "string" };
    if (s.kind === "number") return { ...base, type: s.integer ? "integer" : "number" };
    if (s.kind === "boolean") return { ...base, type: "boolean" };
    if (s.kind === "enum") return { ...base, type: "string", enum: [...s.values] };
    if (s.kind === "array") return { ...base, type: "array", items: s.item.toJsonSchema() };
    if (s.kind === "record") return { ...base, type: "object", additionalProperties: true };
    if (s.kind === "any") return { ...base };
    if (s.kind === "object") {
      const properties = {};
      const required = [];
      for (const [k, field] of Object.entries(s.shape)) {
        properties[k] = field.toJsonSchema();
        if (!field._spec.optional) required.push(k);
      }
      return {
        ...base,
        type: "object",
        properties,
        ...(required.length ? { required } : {}),
      };
    }
    return base;
  }
}

export const liteZ = Object.freeze({
  string: () => new LiteSchema({ kind: "string", typeName: "ZodString" }),
  number: () => new LiteSchema({ kind: "number", typeName: "ZodNumber" }),
  boolean: () => new LiteSchema({ kind: "boolean", typeName: "ZodBoolean" }),
  enum: (values) => new LiteSchema({ kind: "enum", typeName: "ZodEnum", values: [...values] }),
  array: (item) => new LiteSchema({ kind: "array", typeName: "ZodArray", item }),
  record: (valueSchema) => new LiteSchema({ kind: "record", typeName: "ZodRecord", valueSchema }),
  any: () => new LiteSchema({ kind: "any", typeName: "ZodAny" }),
  object: (shape) => new LiteSchema({ kind: "object", typeName: "ZodObject", shape }),
});

export function getSchemaBuilder(customZ = null) {
  if (customZ && typeof customZ.object === "function") return customZ;
  if (detectedZod && typeof detectedZod.object === "function") return detectedZod;
  return liteZ;
}

export const isNativeZodLoaded = Boolean(detectedZod);
