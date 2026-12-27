// Task 2, second half: every way the end of the transaction can go wrong. For each: is COMMIT sent after a failure, how often and
// as what is the client released, what does the caller hear, what does the row hold, and is the pool usable afterwards.
import { db } from "./base.mts";
import { traced, sleep, describe } from "./kit.mts";
import { transact } from "../../projects/yaarian/services/backend/src/db.ts";
import { HttpError } from "../../projects/yaarian/services/backend/src/http.ts";
const p = await db("sfail");
p._clients.forEach((c: any) => c.on("error", () => undefined)); p.on("error", () => undefined); p.on("connect", (c: any) => c.on("error", () => undefined));
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
await q(`CREATE TABLE t(id int PRIMARY KEY, val text); INSERT INTO t VALUES (1,'old');
 CREATE TABLE knob(ms float, fail bool); INSERT INTO knob VALUES (0,false);
 CREATE FUNCTION late() RETURNS trigger LANGUAGE plpgsql AS $$DECLARE k record; BEGIN SELECT * INTO k FROM knob; PERFORM pg_sleep(k.ms/1000); IF k.fail THEN RAISE EXCEPTION 'original refusal'; END IF; RETURN NEW; END$$;
 CREATE CONSTRAINT TRIGGER late AFTER UPDATE ON t DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION late()`);
const kill = (c: any) => q("SELECT pg_terminate_backend($1)", [c.processID]);
const inEnd = { on: false };
type Case = { title: string; ms?: number; fail?: boolean; hook?: any; op?: (db: any) => Promise<any>; hooks?: any };
const change = async (d: any) => { await d.query("UPDATE t SET val='new' WHERE id=1"); inEnd.on = true; };
const isSet = (s: string) => inEnd.on && s.startsWith("SET LOCAL statement_timeout");
const cases: Case[] = [
  { title: "plain success" },
  { title: "connection lost while the statement runs", ms: 600, hook: (s: string, c: any, run: any) => s.startsWith("SET CONSTRAINTS") ? (setTimeout(() => void kill(c), 100), run()) : undefined },
  { title: "connection lost, socket cut without an answer", ms: 600, hook: (s: string, c: any, run: any) => s.startsWith("SET CONSTRAINTS") ? (setTimeout(() => c.connection.stream.destroy(), 100), run()) : undefined },
  { title: "SET LOCAL before it refused by the server", hook: (s: string, c: any) => isSet(s) ? c.query("SET LOCAL statement_timeout = 'x'") : undefined },
  { title: "SET LOCAL before it never answered", hook: (s: string) => isSet(s) ? sleep(1700).then(() => { throw new Error("Query read timeout"); }) : undefined },
  { title: "SET LOCAL before it answered after the end", hook: (s: string, _c: any, run: any) => isSet(s) ? run().then(async (r: any) => { await sleep(1050); return r; }) : undefined },
  { title: "connection lost in SET LOCAL", hook: (s: string, c: any, run: any) => isSet(s) ? kill(c).then(() => sleep(30)).then(run) : undefined },
  { title: "work refused and ROLLBACK refused", fail: true, hook: (s: string) => s === "ROLLBACK" ? Promise.reject(new Error("no rollback")) : undefined },
  { title: "work refused and ROLLBACK never answered", fail: true, hook: (s: string, c: any) => s === "ROLLBACK" ? (c.connection.stream.pause(), setTimeout(() => c.connection.stream.resume(), 900), c.query({ text: "ROLLBACK", query_timeout: 500 })) : undefined },
  { title: "work refused", fail: true },
  { title: "work too slow (server cancels)", ms: 3000 },
  { title: "time over before it", op: async (d) => { await change(d); await sleep(1050); } },
  { title: "answer of the statement arrives too late", hook: (s: string, _c: any, run: any) => s.startsWith("SET CONSTRAINTS") ? run().then(async (r: any) => { await sleep(1050); return r; }) : undefined },
  { title: "COMMIT answered too late", hook: (s: string, _c: any, run: any) => s === "COMMIT" ? run().then(async (r: any) => { await sleep(1050); return r; }) : undefined },
  { title: "connection lost at COMMIT", hook: (s: string, c: any, run: any) => s === "COMMIT" ? kill(c).then(() => sleep(30)).then(run) : undefined },
  { title: "HttpError with commit", op: async (d) => { await change(d); throw new HttpError(409, "conflict", true); } },
  { title: "HttpError with commit, work refused", fail: true, op: async (d) => { await change(d); throw new HttpError(409, "conflict", true); } },
  { title: "HttpError with commit, work too slow", ms: 3000, op: async (d) => { await change(d); throw new HttpError(409, "conflict", true); } },
  { title: "HttpError without commit", op: async (d) => { await change(d); throw new HttpError(409, "conflict"); } },
  { title: "beforeCommit throws", hooks: { beforeCommit() { throw new Error("before"); } } },
  { title: "beforeCommit throws, no time left", op: async (d) => { await change(d); await sleep(1050); }, hooks: { beforeCommit() { throw new Error("before"); } } },
  { title: "afterCommit throws", hooks: { afterCommit() { throw new Error("after"); } } },
  { title: "own statement cancelled by the server", op: async (d) => { await change(d); await d.query("SELECT pg_sleep(3)"); } },
  { title: "own statement refused, caught, then the end", op: async (d) => { await change(d); await d.query("SELECT 1/0").catch(() => undefined); } },
];
const bad: string[] = [];
for (const c of cases) {
  await q("UPDATE knob SET ms=0,fail=false"); await q("UPDATE t SET val='old'");
  await q("UPDATE knob SET ms=$1,fail=$2", [c.ms ?? 0, c.fail ?? false]);
  inEnd.on = false;
  const { pool, t } = traced(p, c.hook);
  const start = performance.now();
  const err = await transact(pool, c.op ?? change, { statementTimeoutMs: 1000, transactionTimeoutMs: 1000, ...c.hooks }).then(() => null, (e: any) => e);
  const heard = Math.round(performance.now() - start);
  // The row must be free now: a second connection takes it without waiting more than 300 ms.
  const look = await p.connect();
  let row: any;
  try { await look.query("BEGIN; SET LOCAL lock_timeout=900"); row = (await look.query("SELECT val FROM t WHERE id=1 FOR UPDATE")).rows[0].val; } catch (e: any) { row = "NOT FREE " + e.code; }
  await look.query("ROLLBACK"); look.release();
  await q("UPDATE knob SET ms=0,fail=false");
  // Every idle client of the pool must be outside a transaction and have the ordinary limit again.
  const held = []; const states = [];
  for (let i = 0; i < 4; i++) { const h = await p.connect(); held.push(h); states.push((await h.query("SELECT current_setting('statement_timeout') AS s, now()=statement_timestamp() AS out")).rows[0]); }
  held.forEach((h) => h.release());
  const clean = states.every((s) => s.s === "15s" && s.out);
  const names = t.sql.map((x) => x[0]);
  const commit = names.includes("COMMIT");
  console.log(JSON.stringify({ title: c.title, heard, error: describe(err), row, commit, end: names.slice(names.findIndex((x) => x.startsWith("UPDATE")) + 1), releases: t.releases, clean }));
  if (t.releases.length !== 1 || !clean || String(row).startsWith("NOT")) bad.push(c.title);
  if (err && !commit && row !== "old") bad.push(c.title + " (value)");
}
console.log("bad:", bad);
await p.end();
