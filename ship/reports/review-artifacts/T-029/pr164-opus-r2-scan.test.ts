// PR #164 (T-029 S5b) Opus round 2: the reviewer's own mutants of rule S5b-1 after the fix (F-T-029-2403, 2446). Copy to services/backend/src/.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
type Edit = [file: string, from: string, to: string];
function rules(edits: Edit[]): string[] {
  const sources = production();
  for (const [file, from, to] of edits) {
    const text = sources.get(file)!;
    expect(text.split(from).length, `${file}: ${from}`).toBe(2);
    sources.set(file, text.replace(from, () => to));
  }
  return [...new Set(s0Violations(sources).map(({ rule }) => rule.split(" ")[0]!))];
}
const SWEEP = 'await lockPairKeys(db, [row.account_a, row.account_b], "shared");';
const CONFIRM = "const side = viewerSide(current, viewer);";
const CASES: Record<string, Edit[]> = {
  "shareAccountRows in confirmOffer": [["consent/confirmation.ts", CONFIRM, `await shareAccountRows(db, [current.account_a]);\n  ${CONFIRM}`]],
  "shareAccountRows through an import alias": [["consent/routes.ts", "import { dbNow, lockCallKey", "import { dbNow, shareAccountRows as sr, lockCallKey"],
    ["consent/routes.ts", SWEEP, "await sr(db, [row.account_a]);"]],
  "FOR SHARE OF the joined accounts": [["consent/routes.ts", SWEEP, 'await db.query("SELECT 1 FROM friendships f JOIN accounts a ON a.id = f.account_a WHERE f.id = $1 FOR SHARE OF a", [row.id]);']],
  "shareAccountRows in the mutual authorizer": [["consent/routes.ts", "await keyedActiveFriendship(fresh, id, friend);", "await shareAccountRows(fresh, [friend]);"]],
  "an account FOR UPDATE in the v3 route": [["consent/v3.ts", "const era = await readServingEra(db, services.config.CONSENT_ERA);", 'const era = await readServingEra(db, services.config.CONSENT_ERA);\n  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [me]);']],
};

describe("S5b-1 after the fix", () => {
  it("control: the real sources have no violation", () => { expect(rules([])).toEqual([]); });
  it.each(Object.entries(CASES))("sees: %s", (_name, edits) => { expect(rules(edits)).toContain("S5b-1"); });
  // Named by the rule text as S0-1's business: the FRIEND's row FOR NO KEY UPDATE must be refused by some rule.
  it("an account FOR NO KEY UPDATE in confirmOffer is refused by some rule", () => {
    const seen = rules([["consent/confirmation.ts", CONFIRM, `await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [current.account_b]);\n  ${CONFIRM}`]]);
    console.log(`PROBE NKU: ${seen.join(",") || "nothing"}`);
    expect(seen).not.toEqual([]);
  });
});
