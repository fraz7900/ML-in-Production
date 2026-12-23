// Reviewer scratch (T-048 S7 round 2, Opus): the same table of failures against the old and the new transact,
// transactWithin and snapshot, with scripted clients. Prints every row in which old and new differ, and counts the rest.
import { Client, type Pool, type PoolClient } from "pg";

import * as newBudget from "./budget.js";
import * as newDb from "./db.js";
import { HttpError } from "./http.js";
import * as oldBudget from "./old-budget.js";
import * as oldDb from "./old-db.js";

type Make = () => unknown;
const coded = (code: string, message = code): Make => () => Object.assign(new Error(message), { code });
const kinds: Record<string, Make> = {
  "57P01": coded("57P01"), "57P02": coded("57P02"), "57P03": coded("57P03"), "08006": coded("08006"), "08P01": coded("08P01"),
  "25P03": coded("25P03"), "57P05": coded("57P05"),
  "23505": coded("23505"), "40P01": coded("40P01"), "55P03": coded("55P03"), "57014": coded("57014"), "42601": coded("42601"),
  ECONNRESET: coded("ECONNRESET"), "ended, no code": () => new Error("Connection terminated unexpectedly"),
  "read expiry": () => new Error("Query read timeout"), "a string": () => "boom",
};
// The kinds after which every later round trip on the connection fails as well.
const deadAfter = new Set(["57P01", "57P02", "57P03", "08006", "25P03", "57P05", "ECONNRESET", "ended, no code"]);

const name = (error: unknown): string => {
  if (error instanceof HttpError) return `Http ${error.status} ${error.code}${error.commit ? " commit" : ""}`;
  if (error instanceof Error) return "code" in error ? `E:${String(error.code)}` : `E:${error.message}`;
  return `value ${String(error)}`;
};

interface Seen { sql: string[]; released: string[]; hooks: string[]; caller: string }

function pool(point: string, kind: string, seen: Seen, real: boolean): Pool {
  let failed = false;
  const respond = async (sql: string) => {
    seen.sql.push(sql.startsWith("SELECT set_config") ? "set_config" : sql);
    if (failed && deadAfter.has(kind)) throw new Error("Connection terminated unexpectedly");
    if (!failed && sql.startsWith(point)) { failed = true; throw kinds[kind]!(); }
    return { rows: [], rowCount: 0 };
  };
  const members = {
    query: (sql: string | { text: string }) => respond(typeof sql === "string" ? sql : sql.text),
    release: (...args: unknown[]) => { seen.released.push(args.length === 0 ? "()" : `(${args[0] instanceof Error || typeof args[0] === "string" ? name(args[0]) : String(args[0])})`); },
  };
  const client = Object.assign(Object.create(real ? Client.prototype : Object.prototype) as object, members);
  return { connect: async () => client } as unknown as Pool;
}

const operations: Record<string, (db: PoolClient) => Promise<unknown>> = {
  "returns": async (db) => { await db.query("STATEMENT"); return "ok"; },
  "throws an error": async (db) => { await db.query("STATEMENT"); throw new Error("operation"); },
  "throws Http 409": async (db) => { await db.query("STATEMENT"); throw new HttpError(409, "conflict"); },
  "throws Http 409 commit": async (db) => { await db.query("STATEMENT"); throw new HttpError(409, "conflict", true); },
  "swallows, returns": async (db) => { await db.query("STATEMENT").catch(() => undefined); return "ok"; },
  "swallows, Http 409 commit": async (db) => { await db.query("STATEMENT").catch(() => undefined); throw new HttpError(409, "conflict", true); },
  "savepoint": async (db) => {
    await db.query("SAVEPOINT s");
    try { await db.query("STATEMENT"); await db.query("RELEASE SAVEPOINT s"); } catch { await db.query("TO SAVEPOINT s"); }
    return "ok";
  },
};
const hookSets: Record<string, (seen: Seen) => newDb.CommitHooks<unknown> | undefined> = {
  "no hooks": () => undefined,
  "hooks": (seen) => ({ beforeCommit: () => { seen.hooks.push("before"); }, afterCommit: () => { seen.hooks.push("after"); }, statementTimeoutMs: 5000 }),
  "before throws": (seen) => ({ beforeCommit: () => { seen.hooks.push("before!"); throw new Error("before"); }, afterCommit: () => { seen.hooks.push("after"); } }),
  "after throws": (seen) => ({ afterCommit: () => { seen.hooks.push("after!"); throw new Error("after"); } }),
};
const points = ["none", "BEGIN", "SET LOCAL", "SELECT set_config", "STATEMENT", "SAVEPOINT", "RELEASE SAVEPOINT", "TO SAVEPOINT", "COMMIT", "ROLLBACK"];

async function run(work: (seen: Seen) => Promise<unknown>): Promise<Seen> {
  const seen: Seen = { sql: [], released: [], hooks: [], caller: "" };
  try { seen.caller = `value ${String(await work(seen))}`; } catch (error) { seen.caller = `throws ${name(error)}`; }
  await new Promise((resolve) => setImmediate(resolve));
  return seen;
}

let rows = 0; let same = 0; let badRelease = 0;
const differences = new Map<string, string[]>();
const wrong: string[] = [];
function compare(label: string, kind: string, before: Seen, after: Seen) {
  rows += 1;
  if (after.released.length !== 1) { badRelease += 1; console.log("RELEASE COUNT", label, kind, after.released); }
  const { released: r1, ...rest1 } = before; const { released: r2, ...rest2 } = after;
  if (JSON.stringify(rest1) !== JSON.stringify(rest2)) wrong.push(`${label} / ${kind}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  if (JSON.stringify(r1) === JSON.stringify(r2)) { same += 1; return; }
  const key = `${label.split(" | ")[0]} | ${kind} | release ${r1.join("+")} -> ${r2.join("+")}`;
  differences.set(key, [...(differences.get(key) ?? []), label]);
}

for (const real of [true, false]) for (const kind of Object.keys(kinds)) for (const point of points) for (const [op, operation] of Object.entries(operations)) {
  for (const [hook, hooks] of Object.entries(hookSets)) {
    const go = (version: typeof newDb.transact) => run((seen) => version(pool(point, kind, seen, real), operation, hooks(seen)));
    compare(`transact | at ${point} | ${op} | ${hook}`, kind, await go(oldDb.transact as typeof newDb.transact), await go(newDb.transact));
  }
  const within = (version: typeof newBudget.transactWithin) => run((seen) => version(pool(point, kind, seen, real), 2000, operation));
  compare(`transactWithin | at ${point} | ${op}`, kind, await within(oldBudget.transactWithin), await within(newBudget.transactWithin));
  const snap = (version: typeof newDb.snapshot) => run((seen) => version(pool(point, kind, seen, real), operation));
  compare(`snapshot | at ${point} | ${op}`, kind, await snap(oldDb.snapshot), await snap(newDb.snapshot));
}
console.log(JSON.stringify({ rows, sameInEverything: same, releaseCountNotOne: badRelease, callerHooksOrSqlDiffer: wrong.length }));
for (const line of wrong.slice(0, 20)) console.log("DIFFERENT", line);
for (const [key, labels] of [...differences].sort()) {
  console.log(`${key}  [${labels.length} rows; at ${[...new Set(labels.map((l) => l.split(" | ")[1]))].join(", ")}]`);
}
