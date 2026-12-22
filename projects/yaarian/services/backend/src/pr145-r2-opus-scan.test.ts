// PR #145 Opus round-2 reproduction for F-T-029-1202 (D-203 item 3): S0-8 misses a quoted identifier `"calls"`.
// A source that locks calls through `FROM "calls" ... FOR SHARE` (and the same with NO KEY UPDATE or KEY SHARE) must be rejected.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const GRANT = `"SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN ('ringing','accepted')) FOR UPDATE"`;

it.each(["SHARE", "KEY SHARE", "NO KEY UPDATE"])("F-T-029-1202: rejects FOR %s on a quoted \"calls\" identifier", (mode) => {
  const sources = production();
  const original = sources.get("calls/routes.ts")!;
  const changed = original.replace(GRANT, `"SELECT * FROM \\"calls\\" WHERE id = $1 FOR ${mode}"`);
  expect(changed).not.toBe(original);
  const found = s0Violations(new Map(sources).set("calls/routes.ts", changed)).filter(({ rule }) => rule.startsWith("S0-8"));
  expect(found).not.toEqual([]);
});
