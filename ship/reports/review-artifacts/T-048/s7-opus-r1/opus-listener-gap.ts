// Reviewer scratch (T-048 S7, Opus): the listener is lost after a sign-in was checked for a new socket and before that
// socket subscribed. The schedule is forced by a wrapper around Revocations.listen; nothing else is changed.
import { randomUUID } from "node:crypto";

import { buildApp, createAppPool, startServer } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { sleep } from "./opus-proxy.js";
import { isolatedDatabase } from "./test-db.js";

const db = await isolatedDatabase();
const name = `t048s7opusg_${process.pid}`;
const url = new URL(db.config.DATABASE_URL);
url.searchParams.set("application_name", name);
const make = (size: number) => createAppPool(url.href, size);
const pools = { foreground: make(10), maintenance: make(3), delivery: make(6), preAuth: make(3) };
const app = buildApp({ pools, config: db.config, redisPrefix: db.redisPrefix });
const port = await startServer(app, 0);

const listen = Revocations.prototype.listen;
let gap = false;
Revocations.prototype.listen = async function wrapped(this: Revocations) {
  await listen.call(this);
  if (!gap) return;
  gap = false;
  await db.pool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND query LIKE 'LISTEN%'`, [name]);
  await sleep(100);
};

const listeners = async () => (await db.pool.query(
  "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1 AND query LIKE 'LISTEN%'", [name])).rows[0].n as number;

async function run(label: string, lose: boolean) {
  const response = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ installId: randomUUID(), handle: `gap_${label}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-01-01", declaredAdult: true }) });
  const { accountId, sessionToken } = await response.json() as { accountId: string; sessionToken: string };
  gap = lose;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
  let code: number | undefined;
  ws.addEventListener("close", (event) => { code = event.code; });
  await new Promise<void>((resolve) => { ws.addEventListener("open", () => resolve()); });
  await sleep(300);
  const listening = await listeners();
  await db.pool.query("DELETE FROM sessions WHERE account_id = $1", [accountId]);
  await sleep(2000);
  console.log(JSON.stringify({ label, listening, stateTwoSecondsAfterSignOut: ws.readyState === 1 ? "open" : "closed", code }));
  ws.close();
  await sleep(100);
}
await run("normal", false);
await run("lost", true);
await run("next", false);
await app.close();
await Promise.all(Object.values(pools).map((pool) => pool.end()));
await db.close();
process.exit(0);
