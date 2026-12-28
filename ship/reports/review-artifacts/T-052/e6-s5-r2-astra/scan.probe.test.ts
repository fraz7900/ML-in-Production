// Fresh Opus, T-052 S6c, question 4: ways round the rule that a person could write without meaning to, and right code that it
// refuses. Prints for each plant what the whole scan says. No database.
import { readdirSync, readFileSync } from "node:fs";
import { it } from "vitest";

import { s0Violations } from "@src/lock-sites.js";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url).pathname;
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const route = (imports: string, body: string) => `${imports}
export function register(app, pool) {
  app.post("/v1/planted", async (request) => {
    await transact(pool, async (db) => { ${body} });
  });
}`;
const HELPER = /export async function lockErasePair[\s\S]*?\n}\n/;
type Plant = [string, (sources: Map<string, string>) => void];
const swap = (sources: Map<string, string>, file: string, from: string | RegExp, to: string) => {
  const text = sources.get(file)!, changed = text.replace(from, () => to);
  if (changed === text) throw new Error(`does not fit: ${file}`);
  sources.set(file, changed);
};
const add = (sources: Map<string, string>, file: string, text: string) => sources.set(file, `${sources.get(file) ?? ""}\n${text}\n`);

const plants: Plant[] = [
  ["nothing", () => undefined],
  // Used elsewhere.
  ["import under another name", (s) => add(s, "friends/p.ts", route('import { lockErasePair as takePair } from "../db.js";', 'await takePair(db, "x");'))],
  ["namespace import", (s) => add(s, "friends/p.ts", route('import * as store from "../db.js";', 'await store.lockErasePair(db, "x");'))],
  ["re-export of db.ts through an index", (s) => { add(s, "index.ts", 'export * from "./db.js";'); add(s, "friends/p.ts", route('import { lockErasePair } from "../index.js";', 'await lockErasePair(db, "x");')); }],
  ["new helper in db.ts that calls it, used in a route", (s) => { add(s, "db.ts", "export async function lockPairOf(db: PoolClient, id: string): Promise<boolean> {\n  return lockErasePair(db, id);\n}"); add(s, "friends/p.ts", route('import { lockPairOf } from "../db.js";', 'await lockPairOf(db, "x");')); }],
  ["second name in db.ts, used in a route", (s) => { add(s, "db.ts", "export { lockErasePair as lockPairOf };"); add(s, "friends/p.ts", route('import { lockPairOf } from "../db.js";', 'await lockPairOf(db, "x");')); }],
  ["new export of call-step.ts that calls it, used in a route", (s) => { add(s, "safety/erase/call-step.ts", "export async function holdPair(db: PoolClient, id: string): Promise<boolean> {\n  return lockErasePair(db, id);\n}"); add(s, "friends/p.ts", route('import { holdPair } from "../safety/erase/call-step.js";', 'await holdPair(db, "x");')); }],
  ["raw key in a route", (s) => add(s, "friends/p.ts", route("", 'await db.query(`SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f`);'))],
  ["raw key over two lines in a route", (s) => add(s, "friends/p.ts", route("", 'await db.query(`SELECT pg_advisory_xact_lock(\n  LEAST(a.lock_seq, b.lock_seq),\n  GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f`);'))],
  ["raw shared key in a route", (s) => add(s, "friends/p.ts", route("", 'await db.query(`SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f`);'))],
  // The helper itself, wrong.
  ["helper: try-lock", (s) => swap(s, "db.ts", "SELECT pg_advisory_xact_lock(LEAST(", "SELECT pg_try_advisory_xact_lock(LEAST(")],
  ["helper: session lock", (s) => swap(s, "db.ts", "SELECT pg_advisory_xact_lock(LEAST(", "SELECT pg_advisory_lock(LEAST(")],
  ["helper: both joins on account_a", (s) => swap(s, "db.ts", "JOIN accounts b ON b.id = f.account_b WHERE f.id = $1`, [friendshipId]);", "JOIN accounts b ON b.id = f.account_a WHERE f.id = $1`, [friendshipId]);")],
  ["helper: right key only in a branch, else shared", (s) => swap(s, "db.ts", HELPER, `export async function lockErasePair(db: PoolClient, friendshipId: string, mode = "exclusive"): Promise<boolean> {
  const { rowCount } = await db.query(mode === "shared" ? \`SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))
    FROM friendships f\` : \`SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))
    FROM friendships f\`, [friendshipId]);
  return rowCount === 1;
}
`)],
  ["helper as `const = async (`, shared", (s) => swap(s, "db.ts", HELPER, `export const lockErasePair = async (db: PoolClient, friendshipId: string): Promise<boolean> => {
  const { rowCount } = await db.query("SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f", [friendshipId]);
  return rowCount === 1;
};
`)],
  ["helper typed `const: Type = async (`, shared", (s) => swap(s, "db.ts", HELPER, `export const lockErasePair: PairLock = async (db, friendshipId) => {
  const { rowCount } = await db.query("SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f", [friendshipId]);
  return rowCount === 1;
};
`)],
  ["helper moved to another file, shared, re-exported by db.ts", (s) => { swap(s, "db.ts", HELPER, 'export { lockErasePair } from "./erase-key.js";\n'); add(s, "erase-key.ts", `export async function lockErasePair(db, id) { await db.query("SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f", [id]); }`); }],
  // Right code.
  ["RIGHT: the name in a // comment elsewhere", (s) => add(s, "friends/p.ts", "// see lockErasePair in db.ts\nexport const a = 1;")],
  ["RIGHT: the name in a string elsewhere", (s) => add(s, "friends/p.ts", 'export const a = "lockErasePair";')],
  ["RIGHT: the helper's statement over two lines", (s) => swap(s, "db.ts", "SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(", "SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq),\n      GREATEST(")],
  ["RIGHT: other table aliases in the helper", (s) => swap(s, "db.ts", /SELECT pg_advisory_xact_lock\(LEAST\(a\.lock_seq, b\.lock_seq\), GREATEST\(a\.lock_seq, b\.lock_seq\)\)/, "SELECT pg_advisory_xact_lock(LEAST(x.lock_seq, y.lock_seq), GREATEST(x.lock_seq, y.lock_seq))")],
];
it("prints each plant with the scan's answer", () => {
  for (const [name, plant] of plants) {
    const sources = production();
    plant(sources);
    const found = s0Violations(sources).map(({ rule, file }) => `${rule} [${file}]`);
    console.log(`NOTE ${found.length ? "RED  " : "GREEN"} ${name}${found.length ? `: ${found.join("; ")}` : ""}`);
  }
});
