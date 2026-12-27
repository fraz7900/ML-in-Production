// Task 3: WITHOUT transactionTimeoutMs the function of the base commit and of the head are run through the same cases. Compared:
// every SQL text, its query_timeout, every release, the error, the value in the table. Real clients and string-only clients.
import { db } from "./base.mts";
import { traced, sleep, describe } from "./kit.mts";
import * as head from "../../projects/yaarian/services/backend/src/db.ts";
import * as old from "./old-db.mts";
import { HttpError } from "../../projects/yaarian/services/backend/src/http.ts";
const p = await db("ssame");
p._clients.forEach((c: any) => c.on("error", () => undefined)); p.on("error", () => undefined); p.on("connect", (c: any) => c.on("error", () => undefined));
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
await q(`CREATE TABLE t(id int PRIMARY KEY, val text); INSERT INTO t VALUES (1,'old');
 CREATE FUNCTION late() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.val='bad' THEN RAISE EXCEPTION 'at commit'; END IF; RETURN NEW; END$$;
 CREATE CONSTRAINT TRIGGER late AFTER UPDATE ON t DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION late()`);
const kill = (c: any) => q("SELECT pg_terminate_backend($1)", [c.processID]);
const set = (v: string) => async (d: any) => { await d.query("UPDATE t SET val=$1 WHERE id=1", [v]); return v; };
const cases: any[] = [
  ["success", set("new")], ["config object and values", async (d: any) => (await d.query({ text: "SELECT $1::int AS n", values: [3] })).rows],
  ["row mode and name", async (d: any) => (await d.query({ text: "SELECT 1 AS n", rowMode: "array", name: "one" })).rows],
  ["with cap", set("new"), { statementTimeoutMs: 400 }], ["cap reached", async (d: any) => { await set("new")(d); await d.query("SELECT pg_sleep(1)"); }, { statementTimeoutMs: 300 }],
  ["cap changed inside", async (d: any) => { await d.query("SELECT 1"); await (d.__set ?? (() => undefined))(); await d.query("SELECT 2"); }],
  ["refused at commit", set("bad")], ["operation throws", async (d: any) => { await set("new")(d); throw new Error("op"); }],
  ["HttpError commit", async (d: any) => { await set("new")(d); throw new HttpError(409, "conflict", true); }],
  ["HttpError no commit", async (d: any) => { await set("new")(d); throw new HttpError(409, "conflict"); }],
  ["HttpError commit refused", async (d: any) => { await set("bad")(d); throw new HttpError(409, "conflict", true); }],
  ["beforeCommit throws", set("new"), { beforeCommit() { throw new Error("before"); } }], ["afterCommit throws", set("new"), { afterCommit() { throw new Error("after"); } }],
  ["killed in a statement", set("new"), {}, (s: string, c: any, run: any) => s.startsWith("UPDATE") ? kill(c).then(() => sleep(30)).then(run) : undefined],
  ["killed at commit", set("new"), {}, (s: string, c: any, run: any) => s === "COMMIT" ? kill(c).then(() => sleep(30)).then(run) : undefined],
  ["client expiry in a statement", set("new"), {}, (s: string, c: any) => s.startsWith("UPDATE") ? c.query({ text: "SELECT pg_sleep(1)", query_timeout: 200 }) : undefined],
  ["client expiry at commit", set("new"), {}, (s: string, c: any) => s === "COMMIT" ? c.query({ text: "SELECT pg_sleep(1)", query_timeout: 200 }) : undefined],
  ["client expiry at rollback", async () => { throw new Error("op"); }, {}, (s: string, c: any) => s === "ROLLBACK" ? c.query({ text: "SELECT pg_sleep(1)", query_timeout: 200 }) : undefined],
  ["rollback refused", async () => { throw new Error("op"); }, {}, (s: string) => s === "ROLLBACK" ? Promise.reject(new Error("no")) : undefined],
  ["begin refused", set("new"), {}, (s: string) => s === "BEGIN" ? Promise.reject(new Error("no")) : undefined],
  ["statement that begins like a control word", async (d: any) => { await d.query("SET LOCAL lock_timeout = 100"); await d.query("SAVEPOINT a"); await d.query("ROLLBACK TO a"); return 1; }],
];
let differ = 0;
for (const plain of [false, true]) for (const [title, op, hooks, hook] of cases) {
  const seen: string[] = [];
  for (const [which, mod] of [["old", old], ["head", head]] as const) {
    await q("UPDATE t SET val='old'");
    const { pool, t } = traced(p, hook);
    // A string-only client: not an instance of pg's Client, as the schedule reproductions inject.
    const use = plain ? { async connect() { const c = await pool.connect(); return { query: (a: any, b: any) => c.query(a, b), release: (e: any) => c.release(e) }; } } : pool;
    const result = await (mod as any).transact(use, async (d: any) => { d.__set = () => (mod as any).setStatementTimeout(d, 700); return op(d); }, hooks && Object.keys(hooks).length ? hooks : undefined)
      .then((v: any) => ["ok", v], (e: any) => [describe(e)]);
    const row = (await q("SELECT val FROM t"))[0].val;
    seen.push(JSON.stringify({ sql: t.sql, releases: t.releases, result, row }));
    if (which === "head") {
      const same = seen[0] === seen[1]; if (!same) { differ++; console.log("DIFFERENT", plain, title, "\n old ", seen[0], "\n head", seen[1]); }
      else console.log("same", plain ? "string client" : "pg client", title, result[0], t.sql.length, "statements", JSON.stringify(t.releases));
    }
  }
}
console.log("cases that differ:", differ);
await p.end();
