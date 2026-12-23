// Reviewer scratch (T-048 S7 round 2, Opus): real PostgreSQL and the real pool with ONE connection. The connection dies
// while a second request waits for it. Shows whether the waiter gets the dying one, and how many lines are logged.
import type { Pool, PoolClient } from "pg";

import { buildApp, createAppPool } from "./app.js";
import { lookupSession } from "./auth/session-lookup.js";
import { Revocations } from "./auth/revocations.js";
import { transactWithin } from "./budget.js";
import { snapshot, transact } from "./db.js";
import { HttpError } from "./http.js";
import * as oldBudget from "./old-budget.js";
import * as oldDb from "./old-db.js";
import { fatal, Proxy, sleep, through } from "./opus-proxy.js";
import { sendFenced } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

const uncaught: string[] = [];
process.on("uncaughtException", (error) => { uncaught.push(error.message); });
process.on("unhandledRejection", (error) => { uncaught.push(`rejection ${String(error)}`); });

const db = await isolatedDatabase();
const direct = new URL(db.config.DATABASE_URL);
const proxy = new Proxy(direct.hostname, Number(direct.port || 5432));
await proxy.open();
const tag = `t048s7r2_${process.pid}`;
const url = through(db.config.DATABASE_URL, proxy.port, tag);
const outcome = (work: Promise<unknown>) => work.then((value) => `ok ${JSON.stringify(value) ?? ""}`,
  (error: { status?: number; code?: string; message: string }) => `fails ${error.status ?? ""} ${error.code ?? ""} ${error.message}`);
const pidOf = (client: unknown) => (client as { processID: number }).processID;

// Answers the first client message that contains `text` with a FATAL of this code, and closes `closeMs` later.
function dieAt(text: string, code: string, closeMs: number) {
  let hit = false;
  proxy.onClientData = (chunk, link) => {
    if (hit || !chunk.includes(text)) return undefined;
    hit = true;
    const packet = fatal();
    packet.write(code, packet.indexOf("57P01"));
    proxy.onServerData = (data, from) => (from === link ? Buffer.alloc(0) : data);
    link.down.write(packet);
    setTimeout(() => { link.down.end(); link.up.destroy(); }, closeMs);
    return undefined;
  };
  return () => hit;
}

async function scenario(label: string, body: (pool: Pool, log: string[]) => Promise<string>, max = 1) {
  uncaught.length = 0;
  const log: string[] = [];
  const pool = createAppPool(url, max);
  const app = buildApp({ pool, config: db.config, redisPrefix: db.redisPrefix, log: (line) => log.push(line) });
  let seen: string;
  try { seen = await body(pool, log); } catch (error) { seen = `SCRIPT ${(error as Error).message}`; }
  await sleep(120);
  proxy.onClientData = undefined; proxy.onServerData = undefined;
  console.log(`${label}: ${seen}; lines=${log.length}${uncaught.length ? ` UNCAUGHT ${uncaught.join()}` : ""}`);
  await app.close();
  await pool.end();
}

async function withWaiter(pool: Pool, first: Promise<unknown>, hit?: () => boolean): Promise<string> {
  const taken: number[] = [];
  pool.on("acquire", (client) => taken.push(pidOf(client)));
  const a = outcome(first);
  await sleep(5);
  const start = Date.now();
  const b = outcome(pool.query("SELECT 1 AS w").then((r) => r.rowCount));
  const result = `first ${await a} | waiter ${await b} after ${Date.now() - start} ms`;
  const pids = taken.slice(-2);
  return `${result} | same connection=${pids.length === 2 && pids[0] === pids[1]}${hit && !hit() ? " | POINT NOT REACHED" : ""}`;
}

const callers: [string, string, (pool: Pool, v: "old" | "new") => Promise<unknown>][] = [
  ["transact", "BEGIN", (p, v) => (v === "old" ? oldDb.transact : transact)(p, (c) => c.query("SELECT 1"))],
  ["transact", "SELECT 41", (p, v) => (v === "old" ? oldDb.transact : transact)(p, (c) => c.query("SELECT 41"))],
  ["transact", "COMMIT", (p, v) => (v === "old" ? oldDb.transact : transact)(p, (c) => c.query("SELECT 1"))],
  ["transact, Http 409 commit", "COMMIT", (p, v) => (v === "old" ? oldDb.transact : transact)(p, async () => { throw new HttpError(409, "conflict", true); })],
  ["transact, Http 409", "ROLLBACK", (p, v) => (v === "old" ? oldDb.transact : transact)(p, async () => { throw new HttpError(409, "conflict"); })],
  ["transact", "SAVEPOINT", (p, v) => (v === "old" ? oldDb.transact : transact)(p, async (c) => { await c.query("SAVEPOINT s").catch(() => undefined); return "swallowed"; })],
  ["transactWithin", "BEGIN", (p, v) => (v === "old" ? oldBudget.transactWithin : transactWithin)(p, 2000, (c) => c.query("SELECT 1"))],
  ["transactWithin", "SELECT 41", (p, v) => (v === "old" ? oldBudget.transactWithin : transactWithin)(p, 2000, (c) => c.query("SELECT 41"))],
  ["transactWithin", "COMMIT", (p, v) => (v === "old" ? oldBudget.transactWithin : transactWithin)(p, 2000, (c) => c.query("SELECT 1"))],
  ["transactWithin, Http 409", "ROLLBACK", (p, v) => (v === "old" ? oldBudget.transactWithin : transactWithin)(p, 2000, async () => { throw new HttpError(409, "conflict"); })],
  ["snapshot", "BEGIN", (p, v) => (v === "old" ? oldDb.snapshot : snapshot)(p, (c) => c.query("SELECT 1"))],
  ["snapshot", "SELECT 41", (p, v) => (v === "old" ? oldDb.snapshot : snapshot)(p, (c) => c.query("SELECT 41"))],
  ["snapshot", "ROLLBACK", (p, v) => (v === "old" ? oldDb.snapshot : snapshot)(p, async () => "read")],
];
const others: [string, string, (pool: Pool) => Promise<unknown>][] = [
  ["pool.query", "SELECT 41", (p) => p.query("SELECT 41")],
  ["sign-in lookup", "BEGIN READ ONLY", (p) => lookupSession(p, "nobody")],
  ["sign-in lookup", "ROLLBACK", (p) => lookupSession(p, "nobody")],
  ["sendFenced", "pg_advisory_lock", (p) => sendFenced({ pool: p, media: {} as never }, "call_x", "nonce")],
  ["sendFenced", "room_provisioning", (p) => sendFenced({ pool: p, media: {} as never }, "call_x", "nonce")],
  ["sendFenced", "pg_advisory_unlock", (p) => sendFenced({ pool: p, media: {} as never }, "call_x", "nonce")],
];

const part = process.argv[2];
if (part === "waiter") {
  for (const code of ["57P01", "25P03", "57P05"]) {
    console.log(`--- ${code}, socket closes 30 ms later`);
    for (const [label, text, go] of callers) for (const version of ["old", "new"] as const) {
      await scenario(`${label} at ${text} [${version}]`, (pool) => { const hit = dieAt(text, code, 30); return withWaiter(pool, go(pool, version), hit); });
    }
    for (const [label, text, go] of others) {
      await scenario(`${label} at ${text}`, (pool) => { const hit = dieAt(text, code, 30); return withWaiter(pool, go(pool), hit); });
    }
  }
}
if (part === "slow-close") {
  for (const version of ["old", "new"] as const) {
    await scenario(`COMMIT dies, socket closes 1000 ms later [${version}]`, (pool) => { const hit = dieAt("COMMIT", "57P01", 1000); return withWaiter(pool, callers[2]![2](pool, version), hit); });
  }
}
if (part === "real") {
  // Real endings by PostgreSQL itself, no invented packet. The process is busy while the FATAL arrives, so it meets the next statement.
  const busy = (ms: number) => { const end = Date.now() + ms; while (Date.now() < end) { /* busy */ } };
  const idle = (setting: string) => async (c: PoolClient) => { await c.query(`SET LOCAL ${setting} = '100ms'`); busy(300); return "done"; };
  for (const version of ["old", "new"] as const) {
    const tx = version === "old" ? oldDb.transact : transact;
    const txw = version === "old" ? oldBudget.transactWithin : transactWithin;
    for (let i = 0; i < 3; i += 1) {
      await scenario(`25P03 by PostgreSQL at COMMIT, transact [${version}]`, (pool) => withWaiter(pool, tx(pool, idle("idle_in_transaction_session_timeout"))));
    }
    await scenario(`25P03 by PostgreSQL at COMMIT, transactWithin [${version}]`, (pool) => withWaiter(pool, txw(pool, 2000, idle("idle_in_transaction_session_timeout"))));
    await scenario(`25P03 by PostgreSQL at a statement, transact [${version}]`, (pool) => withWaiter(pool, tx(pool, async (c) => {
      await idle("idle_in_transaction_session_timeout")(c); return (await c.query("SELECT 1")).rowCount; })));
    await scenario(`57P05 by PostgreSQL at BEGIN, transact [${version}]`, async (pool) => {
      await pool.query("SET idle_session_timeout = '100ms'"); busy(300);
      return withWaiter(pool, tx(pool, (c) => c.query("SELECT 1")));
    });
    await scenario(`57P01 by PostgreSQL at COMMIT, busy process [${version}]`, async (pool) => withWaiter(pool, tx(pool, async (c) => {
      const pid = (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid as number;
      await db.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2", [pid, tag]);
      return "done"; })));
  }
  await scenario("settings of the pool", async (pool) => JSON.stringify((await pool.query(
    "SELECT name, setting FROM pg_settings WHERE name IN ('idle_in_transaction_session_timeout','idle_session_timeout','transaction_timeout') ORDER BY 1")).rows));
  // 08P01 as an ordinary error on a healthy connection.
  for (const [label, go] of [["transact", (p: Pool) => transact(p, (c) => c.query("SELECT $1::text", ["a", "b"]))],
    ["transactWithin", (p: Pool) => transactWithin(p, 2000, (c) => c.query("SELECT $1::text", ["a", "b"]))],
    ["pool.query", (p: Pool) => p.query("SELECT $1::text", ["a", "b"])]] as const) {
    await scenario(`08P01 ordinary, ${label}`, (pool) => withWaiter(pool, go(pool)));
  }
  await scenario("23505-like ordinary error, transact", (pool) => withWaiter(pool, transact(pool, (c) => c.query("SELECT 1/0"))));
}
if (part === "listen") {
  for (const code of ["57P01"]) await scenario(`LISTEN answered with ${code}`, async (pool, log) => {
    const revocations = new Revocations(pool);
    let closed = 0;
    const stop = revocations.subscribe({ accountId: "acct_x", tokenHash: "h", expiresAt: new Date(), checkedAt: new Date() }, () => { closed += 1; });
    const hit = dieAt("LISTEN", code, 30);
    const first = await outcome(revocations.listen());
    await sleep(150);
    const lines = log.length;
    proxy.onClientData = undefined; proxy.onServerData = undefined;
    const again = await outcome(revocations.listen());
    await db.pool.query("SELECT pg_notify('yaarian_session_revocation', 'session:h')");
    await sleep(150);
    stop(); await revocations.close();
    return `reached=${hit()} first listen ${first} | lines for the loss=${lines} | second listen ${again} | revocation delivered ${closed} time(s)`;
  }, 2);
}
await proxy.close();
await db.close();
console.log("done");
process.exit(0);
