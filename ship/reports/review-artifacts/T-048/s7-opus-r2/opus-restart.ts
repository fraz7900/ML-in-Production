// Reviewer scratch (T-048 S7, Opus): the real index.ts behind the proxy, through a whole database restart. Only
// connections with this probe's own application_name are ended.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { fileURLToPath } from "node:url";

import { newOpaqueId } from "@yaarian/shared";

import { Proxy, sleep, through, until } from "./opus-proxy.js";
import { isolatedDatabase } from "./test-db.js";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const db = await isolatedDatabase();
const direct = new URL(db.config.DATABASE_URL);
const proxy = new Proxy(direct.hostname, Number(direct.port || 5432));
await proxy.open();
const name = `t048s7opusr_${process.pid}`;
const url = through(db.config.DATABASE_URL, proxy.port, name);
const kill = async () => (await db.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [name])).rowCount;
const say = (label: string, value: unknown) => console.log(`${label}: ${JSON.stringify(value)}`);

async function freePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => { probe.listen(0, "127.0.0.1", resolve); });
  const { port } = probe.address() as net.AddressInfo;
  await new Promise<void>((resolve) => { probe.close(() => resolve()); });
  return port;
}

interface Server { child: ChildProcess; port: number; out: () => string; err: () => string; exited: Promise<number | null> }
async function start(extra: string[] = []): Promise<Server> {
  const port = await freePort();
  const child = spawn(process.execPath, ["--import", "tsx", ...extra, "src/index.ts"], { cwd,
    env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: url, REDIS_URL: db.config.REDIS_URL, PORT: String(port) } });
  children.push(child);
  let out = ""; let err = "";
  child.stdout!.on("data", (c: Buffer) => { out += c; });
  child.stderr!.on("data", (c: Buffer) => { err += c; });
  const exited = new Promise<number | null>((resolve) => { child.once("exit", resolve); });
  return { child, port, out: () => out, err: () => err, exited };
}
const healthy = (s: Server) => until(async () => fetch(`http://127.0.0.1:${s.port}/healthz`).then((r) => r.status === 200, () => false), 20_000);

const part = process.argv[2];
const children: ChildProcess[] = [];
process.on("exit", () => { for (const child of children) child.kill("SIGKILL"); });
async function mustEnd(): Promise<never> {
await proxy.refuse();
const noDb = await start();
say("start without a database", { exit: await noDb.exited, stderr: noDb.err() });
await proxy.open();
const bug = await start(["--import", "data:text/javascript,setTimeout(()=>{throw new TypeError('bug')},6000)"]);
await healthy(bug);
say("a programming error while running", { exit: await Promise.race([bug.exited, sleep(15_000).then(() => "still running")]), stderr: bug.err() });

await finish();
throw new Error("unreachable");
}
if (part === "3") await mustEnd();
const server = await start();
if (await healthy(server) === undefined) { say("server did not start", server.err()); process.exit(1); }
const base = `http://127.0.0.1:${server.port}`;
const call = (method: string, path: string, token: string, body?: unknown) => fetch(base + path, { method,
  headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.status, (e: Error) => `no answer (${e.message})`);

async function account(handle: string) {
  const r = await fetch(`${base}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ installId: randomUUID(), handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-01-01", declaredAdult: true }) });
  if (r.status !== 201) throw new Error(`register ${r.status}`);
  const made = await r.json() as { accountId: string; sessionToken: string };
  await call("PUT", "/v1/me/profile", made.sessionToken, { interests: ["music"], languages: ["en"] });
  return made;
}
interface Live { state: () => string; code: () => number | undefined; done: Promise<void>; opened: Promise<boolean> }
function live(token: string): Live {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/v1/events`, ["yaarian.v1", token]);
  let code: number | undefined;
  const done = new Promise<void>((resolve) => { ws.addEventListener("close", (e) => { code = e.code; resolve(); }); });
  const opened = new Promise<boolean>((resolve) => {
    ws.addEventListener("open", () => resolve(true)); ws.addEventListener("close", () => resolve(false)); ws.addEventListener("error", () => undefined);
  });
  return { state: () => ["connecting", "open", "closing", "closed"][ws.readyState]!, code: () => code, done, opened };
}

const a = await account("opus_a"); const b = await account("opus_b"); const c = await account("opus_c");
const hashOf = async (id: string) => (await db.pool.query<{ token_hash: string }>("SELECT token_hash FROM sessions WHERE account_id=$1", [id])).rows[0]!.token_hash;
const listeners = async () => (await db.pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity
  WHERE application_name=$1 AND query LIKE 'LISTEN%'`, [name])).rows[0].n as number;
async function timersWork(): Promise<number | undefined> {
  const id = newOpaqueId("freq");
  await db.pool.query(`INSERT INTO friend_requests (id,sender,recipient,intro_prompt_id,created_at,expires_at)
    VALUES ($1,$2,$3,'hi_connect',now()-interval '2 days',now()-interval '1 day')`, [id, a.accountId, b.accountId]);
  return until(async () => (await db.pool.query("SELECT status FROM friend_requests WHERE id=$1", [id])).rows[0].status === "expired", 12_000);
}
say("timer expires a due request before the restart (ms)", await timersWork());

if (part === "1") {
// 1. A whole restart, 5 s away, with a request in a statement, load, and live sockets.
const sa = live(a.sessionToken); const sb = live(b.sessionToken);
say("sockets open", [await sa.opened, await sb.opened]);
await sleep(200);
say("LISTEN connections before", await listeners());
const locker = await db.pool.connect();
await locker.query("BEGIN");
await locker.query("SELECT 1 FROM sessions WHERE token_hash=$1 FOR UPDATE", [await hashOf(a.accountId)]);
const stuck = call("POST", "/v1/session/renew", a.sessionToken);
await sleep(400);
const tally: Record<string, number> = {};
let loading = true;
const load = Array.from({ length: 12 }, async () => {
  while (loading) { const s = String(await call("GET", "/v1/me/profile", b.sessionToken)); tally[s] = (tally[s] ?? 0) + 1; await sleep(20); }
});
await sleep(300);
let logMark = server.out().length;
const cutAt = Date.now();
await proxy.refuse();
say("connections ended", await kill());
say("the request that was in a statement", await stuck);
await locker.query("ROLLBACK"); locker.release();
await Promise.race([Promise.all([sa.done, sb.done]), sleep(3000)]);
say("live sockets after the loss", { states: [sa.state(), sb.state()], codes: [sa.code(), sb.code()], ms: Date.now() - cutAt });
const during = live(a.sessionToken);
say("a new socket while the database is away opens", await during.opened);
say("liveness while away", await fetch(`${base}/healthz`).then((r) => r.status));
await sleep(5000 - (Date.now() - cutAt));
await proxy.open();
const backAt = Date.now();
await until(async () => (await call("GET", "/v1/me/profile", b.sessionToken)) === 200, 10_000);
say("first good answer after the database is back (ms)", Date.now() - backAt);
await sleep(300);
loading = false;
await Promise.all(load);
say("answers under load over the whole restart", tally);
const lines = server.out().slice(logMark).split("\n").filter(Boolean);
const shapes: Record<string, number> = {};
for (const line of lines) { const s = line.replace(/"duration":[\d.]+/, '"duration":N'); shapes[s] = (shapes[s] ?? 0) + 1; }
say("log lines during the restart", shapes);
say("timer expires a due request after the restart (ms)", await timersWork());
say("LISTEN connections before anybody reconnects", await listeners());
const sa2 = live(a.sessionToken);
say("socket reconnects", await sa2.opened);
await sleep(200);
say("LISTEN connections after one reconnect", await listeners());
const outAt = Date.now();
await db.pool.query("DELETE FROM sessions WHERE token_hash=$1", [await hashOf(a.accountId)]);
await Promise.race([sa2.done, sleep(4000)]);
say("sign-out closes the new socket", { state: sa2.state(), code: sa2.code(), ms: Date.now() - outAt });

} else {
// 2. Many losses under load, alternating kinds.
let loading = true;
const tally2: Record<string, number> = {};
const load2 = Array.from({ length: 12 }, async (_, i) => {
  while (loading) {
    const s = String(await (i % 3 ? call("GET", "/v1/me/profile", b.sessionToken) : call("PUT", "/v1/me/profile", c.sessionToken, { interests: ["music"], languages: ["en"] })));
    tally2[s] = (tally2[s] ?? 0) + 1;
  }
});
let cut = 0;
for (let i = 0; i < 40; i += 1) { await sleep(20 + Math.random() * 150); cut += proxy.cutAll((["fatal", "rst", "fin"] as const)[i % 3]!); }
loading = false;
await Promise.all(load2);
say("40 losses in a row", { connectionsCut: cut, answers: tally2, alive: server.child.exitCode === null });
await sleep(500);
const settled = await Promise.all(Array.from({ length: 30 }, () => call("GET", "/v1/me/profile", b.sessionToken)));
say("30 requests at once afterwards", settled.reduce<Record<string, number>>((t, s) => ({ ...t, [String(s)]: (t[String(s)] ?? 0) + 1 }), {}));
say("connections open afterwards (limits 10+3+6+3)", (await db.pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1", [name])).rows[0].n);
say("timer afterwards (ms)", await timersWork());
const sb2 = live(b.sessionToken);
say("socket afterwards", await sb2.opened);
await sleep(200);
await db.pool.query("DELETE FROM sessions WHERE token_hash=$1", [await hashOf(b.accountId)]);
await Promise.race([sb2.done, sleep(4000)]);
say("sign-out afterwards", [sb2.state(), sb2.code()]);
}
say("details in the output", /57P01|ECONN|terminat|yaarian_|SELECT|UPDATE|127\.0\.0\.1/i.test(server.out() + server.err()));
say("stderr", server.err());
server.child.kill("SIGTERM");
say("exit after SIGTERM", await server.exited);

await finish();
async function finish() {
await proxy.close();
await db.close();
console.log("done");
process.exit(0);
}
