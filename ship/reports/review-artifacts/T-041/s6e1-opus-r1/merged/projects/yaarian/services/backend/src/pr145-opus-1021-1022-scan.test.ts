// PR #145 Opus round-1 reproduction for F-T-029-1021 and F-T-029-1022 (drop-in for projects/yaarian/services/backend/src/).
// The S2a change to the S0-1 lock-site rule (lock-sites.ts:155-165) checks only the FIRST account lock in each segment, and it
// accepts any `FOR NO KEY UPDATE` on accounts after the keys, without checking that the row is the caller's own.
// Head 10b73e4: both tests FAIL (s0Violations returns no S0-1 violation).
// Base 5f3f5dc rule (main's lock-sites.ts on the same mutated sources): both mutations are rejected with S0-1.
// Run: cd projects/yaarian/services/backend && npx vitest run src/pr145-opus-1021-1022-scan.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, to);
  expect(changed).not.toBe(original);
  return new Map(sources).set(file, changed);
}
const s01 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-1"));

const OWN_ROW = 'const own = await one<{ status: string }>(db, "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);';
// The anchor follows the legacy OFF's key line (D-200: P exclusive, `friendship` row of the party read); the injected lock is the same.
const OFF_KEYS = 'await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");';

describe("PR #145 Opus: S0-1 after the own-row change", () => {
  it("sanity: the real sources pass", () => {
    expect(s01(production())).toEqual([]);
  });

  // F-T-029-1021: the PR says the rule "still rejects FOR UPDATE outside lockAccounts". It does not when an own-row NKU comes
  // first in the same handler, because only the first ACCOUNT_FU match of a segment is judged.
  it("F-T-029-1021: rejects an account FOR UPDATE placed after the own-row NKU in the settings handler", () => {
    const sources = mutate("consent/routes.ts", OWN_ROW,
      `${OWN_ROW}\n      await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [me]);`);
    expect(s01(sources)).not.toEqual([]);
  });

  // F-T-029-1022: the design's class is "own NKU" (section 3, "Own settings, profile"). The rule accepts NKU on any account row,
  // here on BOTH rows of the pair inside the legacy OFF: exactly the friend-row coupling T-029 removes.
  it("F-T-029-1022: rejects a FOR NO KEY UPDATE on the friend's account row after the keys", () => {
    const sources = mutate("consent/off.ts", OFF_KEYS,
      `${OFF_KEYS}\n  await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE", [[friendship.account_a, friendship.account_b]]);`);
    expect(s01(sources)).not.toEqual([]);
  });
});
