// Reviewer probes (Opus, T-048 S3b round 1), second set: connected askers, where the time for blocks goes, blocks that land first.
import { randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { EVENT_PROTOCOL } from "../delivery.js";
import { isolatedDatabase } from "../test-db.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
let handles = 0;
const handle = () => `pe_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;

describe("reviewer S3b, second set", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let origin: string;
  const lines: string[] = [];
  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, log: (line: string) => lines.push(line) });
    origin = await app.listen({ host: "127.0.0.1", port: 0 });
    redis = new Redis(db.config.REDIS_URL);
    await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'acct_crowd' || lpad(i::text, 24, '0'), 'crowd_' || i, '2026-12-16', true FROM generate_series(1, 60000) i`);
  }, 120_000);
  afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });
  const forget = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  const register = (phone: string, close?: string) => app.inject({ method: "POST", url: "/v1/accounts",
    headers: close === undefined ? {} : { [CLOSE_ACCOUNT_HEADER]: close },
    payload: { installId: phone, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  const create = async (phone: string = randomUUID()) => { await forget(); return RegisterResponse.parse((await register(phone)).json()); };
  const send = (user: RegisterResponse, url: string, payload: object) => app.inject({ method: "POST", url, payload,
    headers: { authorization: `Bearer ${user.sessionToken}` } });
  const watch = async (user: RegisterResponse) => {
    const events: string[] = [];
    const socket = new WebSocket(`${origin.replace("http", "ws")}/v1/events`, [EVENT_PROTOCOL, user.sessionToken]);
    socket.addEventListener("message", (event) => events.push(String((JSON.parse(String(event.data)) as { type: string }).type)));
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
    return { events, socket };
  };
  const dropped = () => lines.filter((line) => line.includes("delivery_dropped")).length;

  it.each([10_000, 20_000, 40_000, 60_000])("G2 closing with %i blocks", async (count) => {
    const phone = randomUUID();
    const old = await create(phone);
    await db.pool.query(`INSERT INTO blocks SELECT 'acct_crowd' || lpad(i::text, 24, '0'), $1 FROM generate_series(1, $2::int) i`, [old.accountId, count]);
    await db.pool.query("ANALYZE blocks");
    const started = performance.now();
    const reply = await register(phone);
    console.log("G2", count, reply.statusCode, Math.round(performance.now() - started), "ms");
  }, 60_000);

  it("G1 160 connected people wait for an answer of the account that closes, and two others go on", async () => {
    const phone = randomUUID();
    const old = await create(phone);
    const askers = [];
    for (let index = 0; index < 160; index++) askers.push(await create());
    const [a, b] = [await create(), await create()];
    const seen = await Promise.all(askers.map(watch));
    const other = await watch(b);
    await forget();
    for (const [index, asker] of askers.entries()) {
      if (index % 50 === 0) await forget();
      expect((await send(asker, "/v1/friend-requests", { to: old.accountId, introPromptId: "new_here" })).statusCode).toBe(201);
    }
    await new Promise((r) => setTimeout(r, 1_500));
    await forget();
    const before = dropped();
    expect((await register(phone)).statusCode).toBe(201);
    let sent = 0;
    const started = Date.now();
    for (; sent < 9; sent++) {
      const made = await send(a, "/v1/friend-requests", { to: b.accountId, introPromptId: "new_here" });
      expect(made.statusCode).toBe(201);
      const id = made.json().id as string;
      await send(a, `/v1/friend-requests/${id}/actions`, { requestId: id, action: "cancel" });
    }
    const chatter = Date.now() - started;
    await new Promise((r) => setTimeout(r, 2_500));
    console.log("G1", JSON.stringify({ askersWithoutEvent: seen.filter(({ events }) => events.length === 0).length, dropped: dropped() - before,
      uninvolvedEventsMissing: 2 * sent - other.events.length, of: 2 * sent, chatter }));
    for (const { socket } of [...seen, other]) socket.close();
  }, 60_000);

  it("A2b blocks that were answered before the registration was sent are all carried over, with others arriving", async () => {
    for (let round = 0; round < 10; round++) {
      const phone = randomUUID();
      const old = await create(phone);
      const people = [await create(), await create(), await create(), await create()];
      await forget();
      const late = people.slice(2).map((person) => send(person, "/v1/blocks", { accountId: old.accountId }));
      await Promise.all(people.slice(0, 2).map((person) => send(person, "/v1/blocks", { accountId: old.accountId })));
      const next = RegisterResponse.parse((await register(phone)).json());
      await Promise.all(late);
      const { rows } = await db.pool.query<{ blocker: string }>("SELECT blocker FROM blocks WHERE target = $1", [next.accountId]);
      for (const person of people.slice(0, 2)) expect(rows.map((row) => row.blocker)).toContain(person.accountId);
    }
  }, 60_000);

  it("H1 an account that only blocks is never used: it may be replaced without end, and each time all its blocks are copied", async () => {
    const phone = randomUUID();
    let mine = await create(phone);
    await db.pool.query(`INSERT INTO blocks SELECT $1, 'acct_crowd' || lpad(i::text, 24, '0') FROM generate_series(1, 1000) i`, [mine.accountId]);
    const count = async () => (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM blocks b JOIN accounts a ON a.id = b.blocker WHERE a.line_id = (SELECT line_id FROM accounts WHERE id = $1) OR a.id = $1", [mine.accountId])).rows[0]!.n;
    const start = await count();
    for (let turn = 0; turn < 10; turn++) mine = await create(phone);
    console.log("H1 rows for 1000 blocks after ten replacements without a question:", start, "->", await count());
  }, 60_000);
});
