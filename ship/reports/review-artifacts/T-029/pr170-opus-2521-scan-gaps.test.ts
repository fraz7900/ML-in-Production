// PR #170 (T-029 S5c) Opus round 1, F-T-029-2521: account locks that S0-9 and S5c-1 do not see. Test-only gap; the production code
// has none of these statements. Copy to projects/yaarian/services/backend/src/ and run alone:
//   npx vitest run src/pr170-opus-2521-scan-gaps.test.ts
// At f192f68 every "gap" row FAILS (the scan returns no violation) and the control row passes.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const ANCHOR = 'await lockCallKey(db, pair, "exclusive");';

describe("F-T-029-2521: POST /v1/calls with an account lock is rejected", () => {
  it.each([
    ["control: SELECT ... FOR UPDATE", "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE"],
    ["gap: DELETE (takes FOR UPDATE, the one mode a foreign-key check waits for)", "DELETE FROM accounts WHERE id = $1"],
    ["gap: LOCK TABLE list (S5b-1 does catch it under consent/**)", "LOCK TABLE calls, accounts IN SHARE MODE"],
    ["gap: comma join", "SELECT 1 FROM calls c, accounts a WHERE c.id = $1 AND a.id = c.caller FOR UPDATE"],
    ["gap: schema-qualified name", "SELECT 1 FROM public.accounts WHERE id = $1 FOR KEY SHARE"],
    ["gap: upsert", "INSERT INTO accounts (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET receive_calls = true"],
  ])("%s", (_name, sql) => {
    const source = production.get("calls/routes.ts")!;
    expect(source).toContain(ANCHOR);
    const mutated = source.replace(ANCHOR, () => `${ANCHOR}\n      await db.query("${sql}", [me]);`);
    const found = s0Violations(new Map(production).set("calls/routes.ts", mutated)).filter(({ rule }) => /^S0-9|^S5c-1/.test(rule));
    expect(found).not.toEqual([]);
  });
});
