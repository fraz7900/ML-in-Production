// Opus review of T-056: the real server and database. Loaded in place of session-gone.test.ts (src/auth).
import { randomBytes } from "node:crypto";
import { Agent, request } from "node:http";
import { connect } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { EVENT_PROTOCOL } from "../delivery.js";
import { idleMedia } from "../pair-lock-harness.js";
import { isolatedDatabase } from "../test-db.js";
import { digest } from "./replace.js";
import { SIGN_IN_LINE } from "./sign-in-line.js";

const newToken = () => `yr1_${randomBytes(32).toString("base64url")}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("probe: the server", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const cleanups: Array<() => unknown> = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 40_000);
  afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
  afterAll(async () => { await suite?.close(); });

  async function person() {
    const id = newOpaqueId("acct"), token = newToken();
    await suite.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, '2026-12-16', true)", [id]);
    await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), id]);
    return { id, token };
  }
  async function server(max = 3) {
    const preAuth = createAppPool(suite.config.DATABASE_URL, max);
    cleanups.push(() => preAuth.end());
    const lines: string[] = [];
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, media: idleMedia, log: (line) => { lines.push(line); },
      pools: { foreground: suite.pool, maintenance: suite.pool, delivery: suite.pool, preAuth } });
    cleanups.push(async () => { app.server.closeAllConnections(); await app.close(); });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const ask = (token: string, path = "/v1/account/status", agent?: Agent, method = "GET") => new Promise<{ status: number; ms: number; body: string }>((resolve) => {
      const start = performance.now();
      const req = request({ host: "127.0.0.1", port, path, method, agent, headers: { authorization: `Bearer ${token}` } }, (reply) => {
        let body = ""; reply.on("data", (chunk) => { body += chunk; });
        reply.on("end", () => resolve({ status: reply.statusCode!, ms: performance.now() - start, body }));
      });
      req.on("error", () => resolve({ status: 0, ms: performance.now() - start, body: "" }));
      req.end();
    });
    return { app, preAuth, lines, port, ask };
  }

  it("S1 one known person with N requests always in the air, for 4 s, and newcomers with good keys", async () => {
    const s = await server(), one = await person();
    for (const [inAir, path] of [[16, "/v1/account/status"], [40, "/v1/account/status"], [40, "/v1/friendships"], [100, "/v1/account/status"]] as const) {
      await s.ask(one.token);
      const agent = new Agent({ keepAlive: true, maxSockets: inAir }), other = await person();
      await s.ask(other.token);
      let stop = false, ok = 0, no = 0;
      const phones = Array.from({ length: inAir }, async () => { while (!stop) { const got = await s.ask(one.token, path, agent); if (got.status === 200) ok++; else no++; } });
      await sleep(300);
      const newcomers = await Promise.all(Array.from({ length: 12 }, person));
      const got: number[] = [], waits: number[] = [], seen: number[] = [];
      const until = performance.now() + 4_000;
      for (const newcomer of newcomers) {
        if (performance.now() > until) break;
        const [first, known] = await Promise.all([s.ask(newcomer.token), s.ask(other.token)]);
        got.push(first.status); waits.push(Math.round(first.ms)); seen.push(known.status);
      }
      stop = true; await Promise.all(phones); agent.destroy();
      console.log(`S1 ${JSON.stringify({ inAir, path, oneKeyAnswered: ok, oneKeyRefused: no, newcomers: got, waits, knownOther: seen })}`);
    }
  }, 120_000);

  it("S2 deletions with unknown keys (the second question goes past the line): the pool's own queue, and LISTEN", async () => {
    const s = await server();
    let most = 0; const watch = setInterval(() => { most = Math.max(most, s.preAuth.waitingCount); }, 1);
    const agent = new Agent({ keepAlive: true, maxSockets: 150 });
    const all = Array.from({ length: 900 }, () => s.ask(newToken(), "/v1/account", agent, "DELETE"));
    const known = await person();
    const socket = connect(s.port, "127.0.0.1"); let text = "";
    cleanups.push(() => socket.destroy());
    socket.on("data", (chunk) => { text += chunk.toString("latin1"); }); socket.on("error", () => undefined);
    socket.write(["GET /v1/events HTTP/1.1", "host: 127.0.0.1", "connection: upgrade", "upgrade: websocket", "sec-websocket-version: 13",
      `sec-websocket-key: ${randomBytes(16).toString("base64")}`, `sec-websocket-protocol: ${EVENT_PROTOCOL}, ${known.token}`, "", ""].join("\r\n"));
    const replies = (await Promise.all(all)).map((one) => one.status);
    clearInterval(watch); agent.destroy();
    for (let i = 0; i < 200 && !text; i++) await sleep(10);
    console.log(`S2 ${JSON.stringify({ mostWaitingInPool: most, statuses: Object.fromEntries([...new Set(replies)].map((x) => [x, replies.filter((y) => y === x).length])), upgrade: text.split("\r\n")[0] })}`);
  }, 60_000);

  it("S3 what the line refuses does nothing: sign-out, deletion, block, report", async () => {
    const s = await server(2), me = await person(), other = await person();
    const before = { ...SIGN_IN_LINE };
    cleanups.push(() => { Object.assign(SIGN_IN_LINE, before); });
    const held: PoolClient[] = [await s.preAuth.connect(), await s.preAuth.connect()];
    cleanups.push(() => { for (const client of held.splice(0)) client.release(); });
    const first = s.ask(newToken());
    await sleep(50);
    Object.assign(SIGN_IN_LINE, { front: 0, back: 0 });
    const post = (url: string, payload: object) => s.app.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${me.token}` } });
    const got = [
      await s.app.inject({ method: "DELETE", url: "/v1/session", headers: { authorization: `Bearer ${me.token}` } }),
      await s.app.inject({ method: "DELETE", url: "/v1/account", headers: { authorization: `Bearer ${me.token}` } }),
      await post("/v1/blocks", { accountId: other.id }), await post("/v1/reports", { accountId: other.id, reason: "spam" }),
      await post(`/v1/calls/${newOpaqueId("call")}/actions`, { action: "end" }),
    ].map((reply) => [reply.statusCode, reply.body]);
    const left = await suite.pool.query("SELECT (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions, (SELECT status FROM accounts WHERE id = $1) AS status, (SELECT count(*)::int FROM blocks) AS blocks, (SELECT count(*)::int FROM reports) AS reports, (SELECT count(*)::int FROM account_erasures) AS erasures", [me.id]);
    console.log(`S3 ${JSON.stringify({ got, left: left.rows[0], words: [...new Set(s.lines.map((line) => (JSON.parse(line) as { error?: string }).error))] })}`);
    for (const client of held.splice(0)) client.release();
    Object.assign(SIGN_IN_LINE, before);
    await first;
    expect((await s.app.inject({ method: "DELETE", url: "/v1/session", headers: { authorization: `Bearer ${me.token}` } })).statusCode).toBe(204);
  }, 30_000);

  // signin-end
  const upgradeHead = (token: string) => ["GET /v1/events HTTP/1.1", "host: 127.0.0.1", "connection: upgrade", "upgrade: websocket", "sec-websocket-version: 13",
    `sec-websocket-key: ${randomBytes(16).toString("base64")}`, `sec-websocket-protocol: ${EVENT_PROTOCOL}, ${token}`, "", ""].join("\r\n");
  const phone = (port: number, text: string) => {
    const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }), heard = { text: "" };
    cleanups.push(() => socket.destroy());
    const closed = new Promise<string>((resolve) => { socket.on("close", () => resolve("closed")); socket.on("end", () => resolve("ended")); });
    socket.on("data", (chunk) => { heard.text += chunk.toString("latin1"); }); socket.on("error", () => undefined);
    socket.write(text);
    return { socket, heard, closed };
  };

  it("E1 a phone that half-closes and still reads: before, while and after the answer", async () => {
    const s = await server(), people = await Promise.all(Array.from({ length: 150 }, person)); // one each: no 429
    const tally: Record<string, number> = {};
    for (let i = 0; i < 300; i++) {
      const good = i % 2 === 0, p = phone(s.port, upgradeHead(good ? people[i / 2]!.token : newToken()));
      const wait = (i % 30) / 5; // 0 to 5.8 ms after the head
      if (wait) await sleep(wait);
      p.socket.end();
      await Promise.race([p.closed, sleep(1_000)]);
      const status = p.heard.text === "" ? "nothing" : /^HTTP\/1\.1 (\d+)/.exec(p.heard.text)?.[1] ?? "?";
      const whole = p.heard.text === "" || (status === "101" ? p.heard.text.includes("\r\n\r\n") : p.heard.text.includes("unauthorized"));
      const key = `${good ? "good" : "wrong"} ${status}${whole ? "" : " CUT"}`;
      tally[key] = (tally[key] ?? 0) + 1;
      p.socket.destroy();
    }
    console.log(`E1 ${JSON.stringify(tally)}`);
    expect(Object.keys(tally).filter((key) => key.includes("CUT"))).toEqual([]);
  }, 120_000);

  it("E2 a phone that sent something after its upgrade and then left: is it noticed?", async () => {
    const s = await server(2), me = await person();
    for (const extra of ["", "\x00"]) {
      const held = [await s.preAuth.connect(), await s.preAuth.connect()];
      let selects = 0;
      for (const client of held) { const q = client.query.bind(client) as (...a: unknown[]) => unknown; client.query = ((...a: unknown[]) => { if (String(a[0]).includes("FROM sessions")) selects++; return q(...a); }) as never; }
      const p = phone(s.port, upgradeHead(me.token));
      await sleep(60);
      if (extra) p.socket.write(extra);
      await sleep(20);
      p.socket.destroy();
      await sleep(80);
      held.forEach((client) => client.release());
      await sleep(150);
      console.log(`E2 ${JSON.stringify({ extraByte: extra !== "", selectsForAPhoneThatLeft: selects })}`);
      for (const client of held) delete (client as unknown as { query?: unknown }).query;
    }
  }, 30_000);

  it("E3 an earlier answer on the same connection, then the upgrade, then the open socket ends in its own way", async () => {
    const s = await server(), me = await person();
    const p = phone(s.port, `GET /health HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n`);
    while (!p.heard.text.includes("true}")) await sleep(2);
    p.heard.text = "";
    p.socket.write(upgradeHead(me.token));
    while (!p.heard.text.includes("\r\n\r\n")) await sleep(2);
    const afterHead = p.heard.text.split("\r\n\r\n")[1]!.length;
    // A masked close frame (1000) and the end in one breath: the server's close frame must still come back.
    p.socket.end(Buffer.from([0x88, 0x82, 0, 0, 0, 0, 0x03, 0xe8]));
    const how = await Promise.race([p.closed, sleep(2_000).then(() => "open")]);
    const rest = Buffer.from(p.heard.text.split("\r\n\r\n")[1]!, "latin1").subarray(afterHead);
    console.log(`E3 ${JSON.stringify({ first: p.heard.text.split("\r\n")[0], how, closeFrame: rest.toString("hex") })}`);
    expect(rest.toString("hex")).toBe("880203e8");
  }, 30_000);

  it("E4 the server closes while an upgrade waits, and while a half-closed one waits", async () => {
    const s = await server(2), me = await person();
    const held = [await s.preAuth.connect(), await s.preAuth.connect()];
    const stays = phone(s.port, upgradeHead(me.token)), leaves = phone(s.port, upgradeHead(me.token));
    await sleep(60);
    leaves.socket.end();
    await Promise.race([leaves.closed, sleep(1_000)]);
    const closing = s.app.close();
    await sleep(30);
    held.forEach((client) => client.release());
    const how = await Promise.race([stays.closed, sleep(5_000).then(() => "still open")]);
    await closing;
    console.log(`E4 ${JSON.stringify({ stays: stays.heard.text.split("\r\n")[0], how, leaves: leaves.heard.text })}`);
  }, 30_000);
});
