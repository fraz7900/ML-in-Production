// Reproductions of F-T-048-241 and 242 (Opus, T-048 S3a round 2). Red today; each line should be refused, or named as unseen.
// Run in this folder: ../../projects/yaarian/node_modules/.bin/vitest run F-T-048-241-242.test.ts --maxWorkers=1
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";

const SRC = join(import.meta.dirname, "../../projects/yaarian/services/backend/src");
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(join(SRC, entry), "utf8")] as const));
const before = (file: string, anchor: string, code: string) => {
  const sources = production();
  const changed = sources.get(file)!.replace(anchor, () => `${code}\n\n${anchor}`);
  expect(changed).not.toBe(sources.get(file));
  return new Map(sources).set(file, changed);
};
const files = (sources: Map<string, string>) => s0Violations(sources).map(({ file }) => file);
const STATUS_END = "// Membership transitions (block"; // the first line after lockAccountForStatus
const PAIR_END = "// The call key C(x, y)"; // the first line after lockPairKeys

it("control: production passes", () => { expect(files(production())).toEqual([]); });

it.each([
  ["241 a statement kept in a constant after the status helper", STATUS_END,
    'export const TAKE_ACCOUNT = "SELECT pg_advisory_xact_lock(0, $1)";'],
  ["241 a class after the status helper", STATUS_END,
    'export class AccountKeys {\n  async take(db: PoolClient, seq: number) { await db.query("SELECT pg_advisory_xact_lock(0, $1)", [seq]); }\n}'],
  ["241 a statement kept in a constant after the pair helper", PAIR_END,
    'export const TAKE_TWO = "SELECT pg_advisory_xact_lock($1, $2)";'],
])("%s", (_, anchor, code) => { expect(files(before("db.ts", anchor, code))).toContain("db.ts"); });

it.each(["pg_advisory_xact_lock_shared", "PG_ADVISORY_XACT_LOCK_SHARED"])("242 a shared account key on the pool, %s", (call) => {
  const sources = production();
  const code = `export async function other(pool: Pool, seq: number) {\n  await pool.query("SELECT ${call}(0, $1)", [seq]);\n}`;
  const rules = s0Violations(new Map(sources).set("friends.ts", `${sources.get("friends.ts")!}\n${code}`)).map(({ rule }) => rule.slice(0, 4));
  expect(rules).toContain("S0-5");
});
