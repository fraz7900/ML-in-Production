// PR #170 (T-029 S5c) Opus round 1, F-T-029-2522: until S5d-2 deletes lockAccounts, no rule stops a route outside consent/**, calls/**,
// the membership routes, the report and the join check from taking account rows FOR UPDATE again. Since S5c a call holds no account
// share, so such a holder that then needs the call row deadlocks with a first mint (the schedule D-230 re-pointed).
// Copy to projects/yaarian/services/backend/src/ and run: npx vitest run src/pr170-opus-2522-legacy-holder.test.ts
// At f192f68 every row FAILS: the scan returns no violation.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

it.each(["chat.ts", "profiles.ts", "rooms/media.ts", "rooms/sweep.ts"])("rejects a new lockAccounts caller in %s", (file) => {
  const code = `\nexport async function holdBoth(db: PoolClient, a: string, b: string, call: string) {
  await lockAccounts(db, a, b);
  await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call]);
}\n`;
  expect(s0Violations(new Map(production).set(file, production.get(file)! + code))).not.toEqual([]);
});
