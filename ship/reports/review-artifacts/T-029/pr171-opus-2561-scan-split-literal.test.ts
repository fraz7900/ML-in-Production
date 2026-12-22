// PR #171 (T-029 S5d-1) Opus round 1. Test-only gaps; the production code has none of these statements.
// Copy to projects/yaarian/services/backend/src/ and run alone: npx vitest run src/pr171-opus-2561-scan-split-literal.test.ts
// F-T-029-2561: at 1790312 both "split" rows FAIL (no violation at all). On main b37e3d0, S0-10 rejects both (its ACCOUNT_FU text
// check), when the same statement is added after main's prelock. Fix: in S0-10 keep "ACCOUNT_FU.test(text) ||" next to reaches(...).
// F-T-029-2563: the "named" row passes at 1790312, and is the only one here that needs the scan's "named ||" check.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const KEYS = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';

describe("the join check prelock with an account lock is rejected", () => {
  it.each([
    ["control: one literal", 'await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [parties.caller]);'],
    ["split FOR UPDATE", 'await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR UPDATE", [parties.caller]);'],
    ["split FOR NO KEY UPDATE", 'await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR NO KEY UPDATE", [parties.caller]);'],
    ["named: a helper passed as a value", "await [db].map(shareAccountRows as never)[0];"],
  ])("%s", (_name, statement) => {
    const source = production.get("rooms/join-check.ts")!;
    expect(source).toContain(KEYS);
    const mutated = source.replace(KEYS, () => `${KEYS}\n    ${statement}`);
    expect(s0Violations(new Map(production).set("rooms/join-check.ts", mutated))).not.toEqual([]);
  });
});
