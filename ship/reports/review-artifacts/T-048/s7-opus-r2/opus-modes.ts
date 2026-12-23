// Reviewer scratch (T-048 S7, Opus): one loss at a time, in every phase of a connection's life. Prints lines logged,
// what the caller saw, uncaught errors, and whether the pool works afterwards.
import { Pool, type PoolClient } from "pg";

import { buildApp, createAppPool } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { transactWithin } from "./budget.js";
import { snapshot, transact } from "./db.js";
import { change } from "./delivery.js";
import { fatal, Proxy, sleep, through } from "./opus-proxy.js";
import { isolatedDatabase } from "./test-db.js";

let uncaught: string[] = [];
process.on("uncaughtException", (error) => { uncaught.push(error.message); console.error("UNCAUGHT", error.message); });
process.on("unhandledRejection", (error) => { uncaught.push(`rejection ${String(error)}`); console.error("UNHANDLED", String(error)); });

const db = await isolatedDatabase();
const direct = new URL(db.config.DATABASE_URL);
const proxy = new Proxy(direct.hostname, Number(direct.port || 5432));
await proxy.open();
const name = `t048s7opus_${process.pid}`;
const url = through(db.config.DATABASE_URL, proxy.port, name);
await db.pool.query("CREATE TABLE opus_commit (id text PRIMARY KEY)");

const kill = () => db.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [name]);
type How = "terminate" | "fin" | "rst" | "fatal";
const lose = async (how: How) => { if (how === "terminate") await kill(); else proxy.cutAll(how); };

async function scenario(label: string, body: (pool: Pool, tools: { log: string[] }) => Promise<string>, max = 1) {
  uncaught = [];
  const log: string[] = [];
  const pool = createAppPool(url, max);
  const app = buildApp({ pool, config: db.config, redisPrefix: db.redisPrefix, log: (line) => log.push(line.trim()) });
  let seen: string;
  try { seen = await body(pool, { log }); } catch (error) { seen = `THREW ${(error as Error).message}`; }
  await sleep(120);
  proxy.onClientData = undefined; proxy.onServerData = undefined; proxy.onAccept = undefined;
  const after = await pool.query("SELECT 1 AS ok").then(() => "ok", (error: Error) => `FAILED ${error.message}`);
  console.log(JSON.stringify({ label, lines: log.length, distinct: [...new Set(log)], seen, next: after, uncaught }));
  await app.close();
  await pool.end();
}

const outcome = (work: Promise<unknown>) => work.then((value) => `resolved ${JSON.stringify(value)}`,
  (error: { status?: number; code?: string; message: string }) => `rejected ${error.status ?? ""} ${error.code ?? ""} ${error.message}`);

for (const how of ["terminate", "fin", "rst", "fatal"] as const) {
  await scenario(`idle in pool / ${how}`, async (pool) => {
    await pool.query("SELECT 1"); await lose(how); return "-";
  });
  await scenario(`during a statement, transact / ${how}`, async (pool) => {
    const work = outcome(transact(pool, (client) => client.query("SELECT pg_sleep(3)")));
    await sleep(150); await lose(how); return work;
  });
  await scenario(`during a statement, pool.query / ${how}`, async (pool) => {
    const work = outcome(pool.query("SELECT pg_sleep(3)"));
    await sleep(150); await lose(how); return work;
  });
  await scenario(`between two statements, transact / ${how}`, async (pool) => outcome(transact(pool, async (client) => {
    await client.query("SELECT 1"); await lose(how); await sleep(100); return (await client.query("SELECT 2")).rowCount;
  })));
  await scenario(`between two statements, transactWithin / ${how}`, async (pool) => outcome(transactWithin(pool, 3000, async (client) => {
    await client.query("SELECT 1"); await lose(how); await sleep(100); return (await client.query("SELECT 2")).rowCount;
  })));
  await scenario(`between two statements, snapshot / ${how}`, async (pool) => outcome(snapshot(pool, async (client) => {
    await client.query("SELECT 1"); await lose(how); await sleep(100); return (await client.query("SELECT 2")).rowCount;
  })));
}

// COMMIT whose reply is lost: the row is there, the caller must be told it failed and no event may go out.
const swallowCommit = () => {
  proxy.onClientData = (chunk) => (chunk.includes("COMMIT") ? "swallow-reply" : undefined);
};
for (const [label, run] of [
  ["transact", (pool: Pool, note: () => void) => transact(pool, (c) => c.query("INSERT INTO opus_commit VALUES ('transact')"), { afterCommit: note })],
  ["transactWithin", (pool: Pool, note: () => void) => transactWithin(pool, 3000, (c) => c.query("INSERT INTO opus_commit VALUES ('transactWithin')")).then(note)],
  ["change", (pool: Pool, note: () => void) => change(pool, async (c: PoolClient, deliver) => {
    await c.query("INSERT INTO opus_commit VALUES ('change')"); deliver.required(async () => note()); })],
] as const) {
  await scenario(`COMMIT reply lost, ${label}`, async (pool) => {
    let told = false;
    swallowCommit();
    const seen = await outcome(run(pool, () => { told = true; }) as Promise<unknown>);
    const stored = (await db.pool.query("SELECT 1 FROM opus_commit WHERE id = $1", [label])).rowCount;
    return `${seen}; stored=${stored}; success announced=${told}`;
  });
}

// While it is being opened: cut before any reply, and after the startup reply began.
await scenario("being opened, cut at accept", async (pool) => {
  proxy.onAccept = (down) => { down.resetAndDestroy(); return false; };
  return outcome(pool.query("SELECT 1"));
});
await scenario("being opened, cut during sign-in", async (pool) => {
  proxy.onServerData = (chunk, link) => { link.up.destroy(); link.down.resetAndDestroy(); return chunk; };
  return outcome(pool.query("SELECT 1"));
});
await scenario("being opened, FATAL instead of sign-in", async (pool) => {
  proxy.onServerData = (_chunk, link) => { setImmediate(() => link.down.end()); return fatal(); };
  return outcome(pool.query("SELECT 1"));
});
await scenario("being opened, no answer at all (2.5 s limit)", async (pool) => {
  proxy.onAccept = () => false;
  const start = Date.now();
  return `${await outcome(pool.query("SELECT 1"))} after ${Date.now() - start} ms`;
});
await scenario("FATAL in the same packet as the end of sign-in", async (pool) => {
  proxy.onServerData = (chunk, link) => {
    if (!chunk.includes(Buffer.from([0x5a, 0, 0, 0, 5]))) return chunk;
    setImmediate(() => link.down.end()); return Buffer.concat([chunk, fatal()]);
  };
  return outcome(pool.query("SELECT 1"));
});

// The listener: lost in the packet that confirms LISTEN, before its own error handler exists.
await scenario("listener lost in the packet that confirms LISTEN", async (pool) => {
  const revocations = new Revocations(pool);
  let armed = false;
  proxy.onClientData = (chunk) => { if (chunk.includes("LISTEN")) armed = true; return undefined; };
  proxy.onServerData = (chunk, link) => {
    if (!armed) return chunk;
    armed = false; setTimeout(() => link.down.end(), 30); return Buffer.concat([chunk, fatal()]);
  };
  const first = await outcome(revocations.listen());
  let closed = 0;
  const stop = revocations.subscribe({ accountId: "acct_x", tokenHash: "h", expiresAt: new Date(), checkedAt: new Date() }, () => { closed += 1; });
  await sleep(200);
  proxy.onServerData = undefined;
  const again = await outcome(revocations.listen());
  await db.pool.query("SELECT pg_notify('yaarian_session_revocation', 'session:h')");
  const before = closed;
  await sleep(150);
  stop();
  await revocations.close();
  return `first listen ${first}; closed by loss=${before}; second listen ${again}; notified afterwards=${closed - before}`;
}, 2);

// A connection used many times: our listener is added once.
await scenario("500 uses of one connection", async (pool) => {
  for (let i = 0; i < 500; i += 1) await transact(pool, (c) => c.query("SELECT 1"));
  const client = await pool.connect();
  const listeners = client.listenerCount("error");
  client.release();
  return `error listeners while checked out=${listeners}, pool connections=${pool.totalCount}`;
});

// Dying at COMMIT with others waiting for the only connection: does a waiter get the dead one?
await scenario("terminated in a statement with 5 waiters on one connection", async (pool) => {
  const first = outcome(transact(pool, (c) => c.query("SELECT pg_sleep(3)")));
  await sleep(100);
  const waiting = Array.from({ length: 5 }, () => outcome(transact(pool, (c) => c.query("SELECT 1 AS w").then((r) => r.rowCount))));
  await sleep(50);
  await kill();
  return JSON.stringify([await first, ...await Promise.all(waiting)]);
});

await proxy.close();
await db.close();
console.log("done");
process.exit(0);
