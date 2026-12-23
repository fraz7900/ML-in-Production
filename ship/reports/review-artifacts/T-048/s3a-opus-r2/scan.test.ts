// Reviewer probes (Opus, T-048 S3a round 2): which spellings of the two special keys does the scan still miss?
// It prints a table; only the control asserts.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";

const SRC = join(import.meta.dirname, "../../projects/yaarian/services/backend/src");
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(join(SRC, entry), "utf8")] as const));
const rules = (sources: Map<string, string>) => [...new Set(s0Violations(sources).map(({ rule, file }) => `${rule.slice(0, 48)} @${file}`))];
const append = (file: string, code: string) => { const s = production(); return s.set(file, `${s.get(file)!}\n${code}`); };
const after = (file: string, anchor: string, code: string) => {
  const s = production();
  const original = s.get(file)!;
  const changed = original.replace(anchor, () => `${code}\n${anchor}`);
  expect(changed).not.toBe(original);
  return s.set(file, changed);
};
const fn = (sql: string) => `export async function other(db: never) {\n  await db.query(\`SELECT ${sql}\`, [1, 2]);\n}`;

it("control: production passes", () => { expect(rules(production())).toEqual([]); });

it("table", { timeout: 60_000 }, () => {
  const X = "pg_advisory_xact_lock";
  const cases: Array<[string, Map<string, string>]> = [
    // spellings in chat.ts
    ["key on the next line", append("chat.ts", fn(`${X}(\n    0,\n    0\n  )`))],
    ["comment with a bracket inside", append("chat.ts", fn(`${X}(/* ( */ 0, 0)`))],
    ["comment before the bracket (named)", append("chat.ts", fn(`${X}/* c */(0, 0)`))],
    ["quoted name (named)", append("chat.ts", fn(`"${X}"(0, 0)`))],
    ["cast with schema", append("chat.ts", fn(`${X}(0::pg_catalog.int4, $1)`))],
    ["shared, cast with schema", append("chat.ts", fn(`${X}_shared(0::pg_catalog.int4, 0)`))],
    ["shared, two casts", append("chat.ts", fn(`${X}_shared(0::int::int4, 0)`))],
    ["shared (0),(0) (named)", append("chat.ts", fn(`${X}_shared((0), (0))`))],
    ["shared by CAST(0 AS int)", append("chat.ts", fn(`${X}_shared(CAST(0 AS int), 0)`))],
    ["shared by two values", append("chat.ts", fn(`${X}_shared($1, $2)`))],
    ["session, name and bracket on two lines", append("chat.ts", fn("pg_advisory_lock\n    (0, 0)"))],
    ["session, one line", append("chat.ts", fn("pg_advisory_lock(0, 0)"))],
    ["session, one-line function (named)", append("chat.ts", 'export async function other(db: never) { await db.query("SELECT pg_advisory_lock(0, 0)"); }')],
    ["session, one-line arrow", append("chat.ts", 'export const other = async (db: never) => { await db.query("SELECT pg_advisory_lock(0, 0)"); };')],
    ["session, line begins with *", append("chat.ts", "const q = `SELECT 1\n  * pg_advisory_lock(0, 0)`;")],
    // placement in db.ts: what follows a helper belongs to the helper's segment unless it starts a known form
    ["db.ts end: function", append("db.ts", fn(`${X}(0, $1)`))],
    ["db.ts after lockNoticeKey: module const with (0, lock_seq)", after("db.ts", "// The account key A(x), exclusive", `const TAKE = "SELECT ${X}(0, lock_seq) FROM accounts WHERE id = $1";`)],
    ["db.ts after lockNoticeKey: module const with ($1, $2)", after("db.ts", "// The account key A(x), exclusive", `const TAKE = "SELECT ${X}($1, $2)";`)],
    ["db.ts after lockNoticeKey: generic arrow with ($1, $2)", after("db.ts", "// The account key A(x), exclusive", `export const other = async <T>(db: T) => { await db.query("SELECT ${X}($1, $2)", [0, 7]); };`)],
    ["db.ts after lockCallKey: bare arrow with ($1, $2)", after("db.ts", "// The notice key R(x, y)", `export const other = async db => { await db.query("SELECT ${X}($1, $2)", [0, 7]); };`)],
    ["db.ts after lockPairKeys: const with ($1, $2)", after("db.ts", "// The call key C(x, y)", `const TAKE = "SELECT ${X}($1, $2)";`)],
    ["db.ts after lockAccountForStatus: const with (0, $1)", after("db.ts", "// Membership transitions (block", `const TAKE = "SELECT ${X}(0, $1)";`)],
    ["db.ts after lockAccountForStatus: class method (0, $1)", after("db.ts", "// Membership transitions (block", `export class Keys {\n  async take(db: never) { await db.query("SELECT ${X}(0, $1)", [7]); }\n}`)],
    ["db.ts after lockAccountForStatus: function (0, $1)", after("db.ts", "// Membership transitions (block", fn(`${X}(0, $1)`))],
    // inside the helper itself
    ["lockPairKeys: account key exclusive as ($1, $2)", (() => { const s = production(); return s.set("db.ts", s.get("db.ts")!.replace(`"SELECT ${X}_shared(0, $1)", [seq]`, () => `"SELECT ${X}($1, $2)", [0, seq]`)); })()],
    ["lockPairKeys: a second exclusive account key ($1, $2)", (() => { const s = production(); return s.set("db.ts", s.get("db.ts")!.replace(`    await db.query("SELECT ${X}_shared(0, $1)", [seq]);`, (m) => `${m}\n    await db.query("SELECT ${X}($1, $2)", [0, seq]);`)); })()],
    // the pool
    ["pool, shared account key, lower case", append("chat.ts", 'export async function other(pool: never) {\n  await pool.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [1]);\n}')],
    ["pool, shared account key, UPPER case", append("chat.ts", 'export async function other(pool: never) {\n  await pool.query("SELECT PG_ADVISORY_XACT_LOCK_SHARED(0, $1)", [1]);\n}')],
    // S0-1: a shared account key before and after db.ts
    ["shared account key in auth/x (before db.ts)", append("auth/routes.ts", fn(`${X}_shared(0, $1)`))],
    ["shared account key in chat.ts (before db.ts)", append("chat.ts", fn(`${X}_shared(0, $1)`))],
    ["shared account key in friends.ts (after db.ts)", append("friends.ts", fn(`${X}_shared(0, $1)`))],
    // must stay allowed
    ["allowed: one key, nested commas", append("friends.ts", fn(`${X}(hashtextextended(concat($1, ',', $2), 0))`))],
    ["allowed: one key by CASE", append("friends.ts", fn(`${X}(CASE WHEN $1 THEN 1 ELSE 2 END)`))],
    ["allowed: comment about ($1, $2)", append("friends.ts", `// never pg_advisory_xact_lock(0, 0) here\nexport const nothing = 1;`)],
  ];
  for (const [name, sources] of cases) console.log(`${rules(sources).length === 0 ? "SILENT " : "refused"} | ${name} | ${rules(sources).join(" ; ")}`);
});
