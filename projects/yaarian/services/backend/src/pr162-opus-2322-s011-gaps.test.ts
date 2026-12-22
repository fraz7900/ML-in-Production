// PR #162 Opus round 1, F-T-029-2322 (MINOR). Place in projects/yaarian/services/backend/src/ and run
//   ../../node_modules/.bin/vitest run src/pr162-opus-2322-s011-gaps.test.ts
// At head 7385e5f all three cases FAIL: S0-11 (and every other S0 rule) accepts these report-route mutants, although the S0-11
// header says the route never takes an exclusive P and its rationale is that no call row is locked. (A call-row FOR KEY SHARE is
// caught, by S0-8 only.) The dynamic H-104 row catches each of these at runtime; this is a scan gap only.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const SHARE = "await shareAccountRows(db, [me, target]);";

const mutants: Record<string, string> = {
  "an extra P exclusive after the share": `${SHARE}\n      await lockPairKeys(db, [me, target], "exclusive");`,
  "lockMembership (A S, P X) after the share": `${SHARE}\n      await lockMembership(db, me, target);`,
  "a call row FOR UPDATE after the share": `${SHARE}\n      await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [body.callId]);`,
};

for (const [name, replacement] of Object.entries(mutants)) {
  it(`S0-11 rejects ${name}`, () => {
    const sources = production();
    const original = sources.get("safety/routes.ts")!;
    const changed = original.replace(SHARE, replacement);
    expect(changed).not.toBe(original);
    expect(s0Violations(new Map(sources).set("safety/routes.ts", changed)).filter(({ rule }) => rule.startsWith("S0-11"))).not.toEqual([]);
  });
}
