// Review scratch: copies src, tests and test-support into data/mutants/<name>/ and applies one mutation to each copy.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "../..");
const D = "src/serverData.ts";
const C = "src/api/client.ts";
const E = "src/events/serverEvents.ts";
const R = "src/api/errors.ts";
const MUTANTS = {
  "00-control": [],
  "01-array-no-descent": [[D, "value.map((item) => knownPart(element, item))", "value"]],
  "02-nullable-optional-no-descent": [[D, "return knownPart((def as z.core.$ZodOptionalDef).innerType, value);", "return value;"]],
  "03-pipe-no-descent": [[D, "return knownPart((def as z.core.$ZodPipeDef).in, value);", "return value;"]],
  "04-union-no-descent": [[D, "option === undefined ? value : knownPart(option, value)", "value"]],
  "05-union-first-option": [[D, "return field !== undefined && z.core.safeParse(field, value[discriminator]).success;", "return field !== undefined;"]],
  "06-in-instead-of-own": [[D, "Object.prototype.hasOwnProperty.call(shape, key)", "key in shape"]],
  "07-no-strict-parse": [[D, "return parsed.success ? { ok: true, data: parsed.data } : { ok: false };", "return parsed.success ? { ok: true, data: parsed.data } : { ok: true, data: knownPart(schema, raw) as T };"]],
  "08-no-size-limit": [[D, "if (text.length > maxChars) return undefined;", ""]],
  "09-log-dropped-names": [[D, "return Object.fromEntries(", "for (const key of Object.keys(value)) if (!Object.prototype.hasOwnProperty.call(shape, key)) console.warn(key);\n      return Object.fromEntries("]],
  "10-loose-error-body": [[R, "const parsed = schema.safeParse(body);", "const parsed = schema.safeParse(typeof body === \"object\" && body !== null && \"error\" in body ? { error: body.error } : body);"]],
  "11-replies-not-dropped": [[C, "const parsed = parseServerData(spec.response, await readJson(response));\n    if (!parsed.ok)", "const parsed = spec.response.safeParse(await readJson(response));\n    if (!parsed.success)"]],
  "12-frames-not-dropped": [[E, "const parsed = parseServerData(schema, raw);\n  if (parsed.ok)", "const parsed = schema.safeParse(raw);\n  if (parsed.success)"]],
  "13-offer-any-friendship": [[C, "CallConsentOffer.refine((offer) => offer.friendshipId === friendshipId)", "(void friendshipId, CallConsentOffer)"]],
  "14-unknown-type-closes": [[E, "version !== expectedVersion ?", "(version !== expectedVersion || typeof (raw as { type?: unknown }).type === \"string\") ?"]],
  "15-keep-top-level-extras": [[D, "return parsed.success ? { ok: true, data: parsed.data }", "return parsed.success ? { ok: true, data: (isRecord(raw) ? { ...raw, ...(parsed.data as object) } : parsed.data) as T }"]],
  "16-error-names-keys": [[C, "if (!parsed.ok) throw new ApiError(\"invalid_response\", response.status);", "if (!parsed.ok) throw Object.assign(new ApiError(\"invalid_response\", response.status), { keys: \"zzzFuture\" });"]],
  "17-new-endpoint-no-case": [[C, "  async block(input: unknown)", "  async getClubs(): Promise<ProfileCard> {\n    return await this.request({ method: \"GET\", path: \"/v1/clubs\", response: ProfileCard });\n  }\n\n  async block(input: unknown)"]],
  "18-new-field-in-reply-schema": [["src/api/endpoints.ts", "export const FriendshipList = z.strictObject({ items: z.array(Friendship).max(MAX_LIST_ITEMS) });", "export const FriendshipList = z.strictObject({ items: z.array(Friendship).max(MAX_LIST_ITEMS), byId: z.record(z.string(), Friendship).optional() });"]],
  "19-frame-limit-tiny": [[D, "MAX_FRAME_CHARS = 64 * 1024", "MAX_FRAME_CHARS = 4 * 1024"]],
  "20-reply-limit-1M": [[D, "MAX_REPLY_CHARS = 2 * 1024 * 1024", "MAX_REPLY_CHARS = 1024 * 1024"]],
  "21-arrow-endpoint-no-case": [[C, "  async block(input: unknown)", "  readonly getClubs = async (): Promise<ProfileCard> => await this.request({ method: \"GET\", path: \"/v1/clubs\", response: ProfileCard });\n\n  async block(input: unknown)"]],
};
for (const [name, edits] of Object.entries(MUTANTS)) {
  const root = join(app, "data/mutants", name);
  mkdirSync(root, { recursive: true });
  for (const dir of ["src", "test-support"]) cpSync(join(app, dir), join(root, dir), { recursive: true });
  for (const test of ["unknownFields", "apiClient", "callApi", "consentContract", "handleBookSession", "profileSetup"]) {
    cpSync(join(app, "__tests__", `${test}.test.ts`), join(root, "__tests__", `${test}.test.ts`));
  }
  for (const [file, from, to] of edits) {
    const path = join(root, file);
    const text = readFileSync(path, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: anchor found ${text.split(from).length - 1} times`);
    writeFileSync(path, text.replace(from, () => to));
  }
}
console.log(`${Object.keys(MUTANTS).length} copies`);
