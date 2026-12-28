// Point 2: what the new rule and the older ones say to ways round the rule that a person could write by accident, and to right code.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

import { expect, it } from "vitest";

import { s0Violations } from "@src/lock-sites.js";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url);
const sources = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(new URL(entry, SRC), "utf8")] as const));
const put = (...files: Array<[string, string]>) => { const all = sources(); for (const [file, text] of files) all.set(file, text); return all; };
const add = (file: string, text: string, ...more: Array<[string, string]>) => put([file, `${sources().get(file)!}\n${text}\n`], ...more);
const swap = (file: string, from: string, to: string) => {
  const text = sources().get(file)!;
  if (!text.includes(from)) throw new Error(`no such text in ${file}`);
  return put([file, text.replace(from, () => to)]);
};
const route = (head: string, body: string): [string, string] => ["friends/planted.ts", `${head}
export function register(app, pool) {
  app.post("/v1/planted", async (request) => {
    await transact(pool, async (db) => { ${body} });
  });
}
`];
const KEY = "LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)";
const FROM = "FROM friendships f JOIN accounts a ON a.id = f.account_a JOIN accounts b ON b.id = f.account_b WHERE f.id = $1";
const raw = (call: string) => route("", `await db.query(\`SELECT ${call} ${FROM}\`, [request.body.id]);`);

const wrong: Record<string, () => Map<string, string>> = {
  "import under another name": () => put(route('import { lockErasePair as take } from "../db.js";', "await take(db, 'x');")),
  "namespace import": () => put(route('import * as store from "../db.js";', "await store.lockErasePair(db, 'x');")),
  "namespace import, by string": () => put(route('import * as store from "../db.js";', "await store['lockErasePair'](db, 'x');")),
  "dynamic import": () => put(route("", "const { lockErasePair } = await import('../db.js'); await lockErasePair(db, 'x');")),
  "re-export from a third file": () => put(["friends/keys.ts", 'export { lockErasePair as take } from "../db.js";'], route('import { take } from "./keys.js";', "await take(db, 'x');")),
  "handed over as a value": () => put(route('import { lockErasePair } from "../db.js";', "await withKey(lockErasePair, db);")),
  "comment inside the name's call": () => put(route('import { lockErasePair } from "../db.js";', "await lockErasePair /* pair */ (db, 'x');")),
  "second name in db.ts": () => add("db.ts", "export { lockErasePair as takePair };", route('import { takePair } from "../db.js";', "await takePair(db, 'x');")),
  "wrapper in db.ts": () => add("db.ts", "export async function takePair(db: PoolClient, id: string) { return lockErasePair(db, id); }", route('import { takePair } from "../db.js";', "await takePair(db, 'x');")),
  "re-export from the step": () => add("safety/erase/call-step.ts", 'export { lockErasePair as takePair } from "../../db.js";', route('import { takePair } from "../safety/erase/call-step.js";', "await takePair(db, 'x');")),
  "star re-export from the step": () => add("safety/erase/call-step.ts", 'export * from "../../db.js";', route('import { lockErasePair } from "../safety/erase/call-step.js";', "await lockErasePair(db, 'x');")),
  "raw exclusive key": () => put(raw(`pg_advisory_xact_lock(${KEY})`)),
  "raw exclusive key over two lines": () => put(raw(`pg_advisory_xact_lock(\n  LEAST(a.lock_seq, b.lock_seq),\n  GREATEST(a.lock_seq, b.lock_seq))`)),
  "raw exclusive key in capitals": () => put(raw(`PG_ADVISORY_XACT_LOCK(${KEY})`)),
  "raw exclusive key, try": () => put(raw(`pg_try_advisory_xact_lock(${KEY})`)),
  "raw exclusive key, session": () => put(raw(`pg_advisory_lock(${KEY})`)),
  "raw exclusive key with casts": () => put(raw("pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq)::int, GREATEST(a.lock_seq, b.lock_seq)::int)")),
  "raw key, qualified name": () => put(raw(`pg_catalog.pg_advisory_xact_lock(${KEY})`)),
  "raw shared key": () => put(raw(`pg_advisory_xact_lock_shared(${KEY})`)),
  "helper: both joins on account_a": () => swap("db.ts", "JOIN accounts b ON b.id = f.account_b WHERE f.id = $1`, [friendshipId]);\n  return rowCount === 1;", "JOIN accounts b ON b.id = f.account_a WHERE f.id = $1`, [friendshipId]);\n  return rowCount === 1;"),
  "helper: gone from db.ts, own key in the step": () => swap("db.ts", "export async function lockErasePair(", "export async function lockEraseKey("),
};
const right: Record<string, () => Map<string, string>> = {
  "the real sources": sources,
  "the name in a line comment": () => put(route("// see lockErasePair", "await db.query('SELECT 1');")),
  "the name in a block comment": () => put(route("/* lockErasePair holds the pair */", "await db.query('SELECT 1');")),
  "a longer name": () => put(route("const lockErasePairs = 1;", "await db.query('SELECT 1');")),
  "a later step of the job that calls eraseCallStep": () => put(["safety/erase/next.ts", 'import { eraseCallStep } from "./call-step.js";\nexport const next = (pool, id) => eraseCallStep(pool, id);']),
  "the name in a log word": () => put(["safety/erase/next.ts", 'export const word = "lockErasePair waits";']),
  "the helper's statement over two lines": () => swap("db.ts", `pg_advisory_xact_lock(${KEY})\n    FROM friendships f`, `pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq),\n      GREATEST(a.lock_seq, b.lock_seq))\n    FROM friendships f`),
};

it("ways", () => {
  const out: string[] = [];
  for (const [title, list] of [["WRONG", wrong], ["RIGHT", right]] as const) {
    for (const [name, make] of Object.entries(list)) {
      const rules = [...new Set(s0Violations(make()).map(({ rule, file }) => `${file}: ${rule}`))];
      out.push(`${title} ${name} => ${rules.length ? rules.join(" | ") : "NOTHING SAID"}`);
    }
  }
  writeFileSync(new URL("ways.txt", import.meta.url), `${out.join("\n")}\n`);
  expect(out[Object.keys(wrong).length]).toBe("RIGHT the real sources => NOTHING SAID");
}, 200_000);
