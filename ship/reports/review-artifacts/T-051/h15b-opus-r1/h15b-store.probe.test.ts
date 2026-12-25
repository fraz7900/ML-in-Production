// Fresh Opus, T-051 H15b: what the cut at the close does to something that is being stored, and how long the real process
// takes to stop after SIGTERM. Records only. Own schema; the server makes its own pools, as in production.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15b-store-${version}.txt`, import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const register = (handle: string) => {
  const body = JSON.stringify({ installId: randomUUID(), handle, clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
  return ["POST /v1/accounts HTTP/1.1", "Host: x", "Content-Type: application/json", `Content-Length: ${body.length}`, "", body].join("\r\n");
};
function open(port: number, bytes: string) {
  let answer = "";
  const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => { if (bytes) socket.write(bytes); });
  socket.on("error", () => undefined).on("data", (chunk) => { answer += chunk.toString("latin1"); });
  return { socket, answer: () => answer, status: () => answer.split("\r\n")[0] || "no answer" };
}

it("a registration that is in its COMMIT when the connection is cut", { timeout: 60_000 }, async () => {
  await db.pool.query(`CREATE FUNCTION h15b_wait() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.handle LIKE 'h15b_slow%' THEN PERFORM pg_sleep(4); END IF; RETURN NULL; END $$`);
  await db.pool.query(`CREATE CONSTRAINT TRIGGER h15b_wait AFTER INSERT ON accounts DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION h15b_wait()`);
  const app = buildApp({ config: { ...db.config } });
  const failures: string[] = [];
  const onRejection = (error: unknown) => { failures.push(String(error)); };
  process.on("unhandledRejection", onRejection);
  const port = await startServer(app, 0);
  app.server.requestTimeout = 1_000;
  const one = open(port, register("h15b_slow_one"));
  await pause(700);
  const waiting = (await db.pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE query = 'COMMIT' AND state = 'active'")).rows[0].n;
  const start = performance.now();
  const result = await Promise.race([app.close().then(() => "closed", (error) => `failed ${error}`), pause(20_000).then(() => "STILL OPEN")]);
  const took = Math.round(performance.now() - start);
  await pause(500);
  const accounts = (await db.pool.query("SELECT count(*)::int AS n FROM accounts WHERE handle = 'h15b_slow_one'")).rows[0].n;
  const sessions = (await db.pool.query("SELECT count(*)::int AS n FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE a.handle = 'h15b_slow_one'")).rows[0].n;
  process.off("unhandledRejection", onRejection);
  say(`registration in its COMMIT (commits active ${waiting}), limit set to 1 s: close ${result} after ${took} ms; client got ${one.status()}; accounts ${accounts}, sessions ${sessions}; unhandled ${failures.length}`);
  one.socket.destroy();
  await db.pool.query("DROP TRIGGER h15b_wait ON accounts");
});

// The real entry point. The fault loader does not reach a child, so this part is about the new code only.
it.runIf(version === "new")("SIGTERM to the real process", { timeout: 200_000 }, async () => {
  const run = async (name: string, port: number, prepare: (port: number) => Promise<Array<{ socket: { destroy(): void } }>>, second?: number) => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: BACKEND, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL, PORT: String(port) } });
    let errors = "";
    child.stderr.on("data", (chunk) => { errors += chunk; });
    child.stdout.resume();
    const gone = new Promise<string>((resolve) => child.once("exit", (code, signal) => resolve(`exit ${code ?? signal}`)));
    try {
      let up = false;
      for (let index = 0; index < 100 && !up; index += 1) {
        up = await fetch(`http://127.0.0.1:${port}/health`).then((response) => response.ok, () => false);
        if (!up) await pause(200);
      }
      if (!up) { say(`PROCESS ${name}: did not start ${errors.slice(0, 200)}`); return; }
      const clients = await prepare(port);
      await pause(500);
      const start = performance.now();
      child.kill("SIGTERM");
      if (second !== undefined) { await pause(second); child.kill("SIGTERM"); }
      const result = await Promise.race([gone, pause(90_000).then(() => "STILL RUNNING")]);
      say(`PROCESS ${name}: ${result} after ${((performance.now() - start) / 1_000).toFixed(1)} s${errors ? ` stderr ${errors.slice(0, 200)}` : ""}`);
      for (const { socket } of clients) socket.destroy();
    } finally {
      child.kill("SIGKILL");
    }
  };
  const events = async (port: number) => {
    const made = open(port, register(`h15b_ws_${port}`));
    await pause(700);
    const token = /"sessionToken":"([^"]+)"/.exec(made.answer())?.[1] ?? "none";
    made.socket.destroy();
    const one = open(port, ["GET /v1/events HTTP/1.1", "Host: x", "Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13",
      `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, `Sec-WebSocket-Protocol: yaarian.v1, ${token}`, "", ""].join("\r\n"));
    await pause(1_000);
    say(`   events socket: ${one.status()}`);
    return [one];
  };
  await Promise.all([
    run("nobody connected", 38_411, async () => []),
    run("an idle connection, used", 38_412, async (port) => [open(port, "GET /v1/catalog HTTP/1.1\r\nHost: x\r\n\r\n")]),
    run("a connection that never sent anything", 38_413, async (port) => [open(port, "")]),
    run("a phone that is gone, its events socket open", 38_414, events),
    run("a connection that never sent anything, SIGTERM again after 2 s", 38_415, async (port) => [open(port, "")], 2_000),
  ]);
});
