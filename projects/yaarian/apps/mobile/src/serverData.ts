import { z } from "zod";

/**
 * The one place the app reads data the server sent (REST replies and socket frames). PROJECT.md, Privacy, D-260:
 * the app drops keys it does not know, so that an installed app keeps working when the server adds a field. The
 * shared schemas stay strict and check the known part unchanged. Dropped keys and their names go nowhere.
 */

/** Longest reply parsed, in characters. The largest valid one (200 messages, fully escaped) is about 1.52 M. */
export const MAX_REPLY_CHARS = 2 * 1024 * 1024;
/** Longest socket frame read, in characters. A frame carries at most one message. */
export const MAX_FRAME_CHARS = 64 * 1024;

export type ServerData<T> = { ok: true; data: T } | { ok: false };

/** The JSON value of `text`, or undefined when it is too long to read or is not JSON. */
export function parseJsonText(text: string, maxChars: number): unknown {
  if (text.length > maxChars) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The option of a discriminated union that the value names. A plain union has none: the app does not guess. */
function namedOption(def: z.core.$ZodDiscriminatedUnionDef, value: unknown): z.core.$ZodType | undefined {
  const { discriminator, options } = def;
  if (discriminator === undefined || !isRecord(value)) return undefined;
  return options.find((option) => {
    const field = (option._zod.def as z.core.$ZodObjectDef).shape?.[discriminator];
    return field !== undefined && z.core.safeParse(field, value[discriminator]).success;
  });
}

/**
 * `value` with only the declared keys wherever `schema` declares an object. No value is added or changed, and
 * anything else is returned as it came, for the strict parse to judge. It never enters an unknown key, so its
 * depth is bounded by the schema.
 */
function knownPart(schema: z.core.$ZodType, value: unknown): unknown {
  const def = schema._zod.def;
  switch (def.type) {
    case "object": {
      const { shape, catchall } = def as z.core.$ZodObjectDef;
      if (!isRecord(value) || (catchall !== undefined && catchall._zod.def.type !== "never")) return value;
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => Object.prototype.hasOwnProperty.call(shape, key))
          .map(([key, item]) => [key, knownPart(shape[key]!, item)]),
      );
    }
    case "array": {
      const { element } = def as z.core.$ZodArrayDef;
      return Array.isArray(value) ? value.map((item) => knownPart(element, item)) : value;
    }
    case "optional":
    case "nullable":
      return knownPart((def as z.core.$ZodOptionalDef).innerType, value);
    case "pipe":
      return knownPart((def as z.core.$ZodPipeDef).in, value);
    case "union": {
      const option = namedOption(def as z.core.$ZodDiscriminatedUnionDef, value);
      return option === undefined ? value : knownPart(option, value);
    }
    default:
      return value;
  }
}

/** Drops unknown keys, then parses with the strict schema. A failure carries no detail: it would name keys. */
export function parseServerData<T>(schema: z.ZodType<T>, raw: unknown): ServerData<T> {
  const parsed = schema.safeParse(knownPart(schema, raw));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false };
}
