// Reviewer probes (Opus, T-048 S3b round 1): what a large number of blocks or requests costs, and whose events are lost.
import { randomUUID } from "node:crypto";
import { monitorEventLoopDelay } from "node:perf_hooks";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { EVENT_PROTOCOL } from "../delivery.js";
import { isolatedDatabase } from "../test-db.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
let handles = 0;
const handle = () => `pd_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;

describe("reviewer S3b, large numbers", () => {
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
    // 100,000 other people.
    await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'acct_crowd' || lpad(i::text, 24, '0'), 'crowd_' || i, '2026-12-16', true FROM generate_series(1, 100000) i`);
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
  const requests = (id: string, count: number, from = 1) => db.pool.query(`INSERT INTO friend_requests
    (id, sender, recipient, intro_prompt_id, created_at, expires_at)
    SELECT 'freq_' || replace(gen_random_uuid()::text, '-', ''), 'acct_crowd' || lpad(i::text, 24, '0'), $1, 'new_here', now(), now() + interval '14 days'
    FROM generate_series($3::int, $3::int + $2::int - 1) i`, [id, count, from]);
  const dropped = () => lines.filter((line) => line.includes("delivery_dropped")).length;

  it.each([["requests", 100], ["requests", 1_000], ["requests", 10_000], ["requests", 50_000], ["blocks", 1_000], ["blocks", 10_000],
    ["blocks", 100_000]] as const)("F1 closing with %s: %i", async (what, count) => {
    const phone = randomUUID();
    const old = await create(phone);
    if (what === "requests") await requests(old.accountId, count);
    else await db.pool.query(`INSERT INTO blocks SELECT 'acct_crowd' || lpad(i::text, 24, '0'), $1 FROM generate_series(1, $2::int) i`, [old.accountId, count]);
    await db.pool.query("ANALYZE friend_requests");
    const before = dropped();
    const loop = monitorEventLoopDelay({ resolution: 5 });
    loop.enable();
    const started = performance.now();
    const reply = await register(phone);
    const took = Math.round(performance.now() - started);
    await new Promise((r) => setTimeout(r, 50));
    loop.disable();
    console.log("F1", what, count, JSON.stringify({ status: reply.statusCode, ms: took, longestStallMs: Math.round(loop.max / 1e6), dropped: dropped() - before }));
  }, 60_000);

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

  it.each([50, 200, 1_000])("F2 whose events are lost when an account with %i pending requests closes", async (count) => {
    const lost = { theirs: 0, uninvolved: 0 };
    const rounds = 5;
    for (let round = 0; round < rounds; round++) {
      const phone = randomUUID();
      const old = await create(phone);
      const [asker, a, b] = [await create(), await create(), await create()];
      await requests(old.accountId, count, 1 + round * count);
      // The watched person asked last, so their request is among the many.
      expect((await send(asker, "/v1/friend-requests", { to: old.accountId, introPromptId: "new_here" })).statusCode).toBe(201);
      const [askerSees, bSees] = [await watch(asker), await watch(b)];
      await forget();
      const closing = register(phone);
      // Uninvolved people: a asks b, over and over while the closing runs.
      let sent = 0;
      let going = true;
      const chatter = (async () => {
        while (going && sent < 9) {
          const made = await send(a, "/v1/friend-requests", { to: b.accountId, introPromptId: "new_here" });
          if (made.statusCode !== 201) break;
          const id = made.json().id as string;
          await send(a, `/v1/friend-requests/${id}/actions`, { requestId: id, action: "cancel" });
          sent++;
        }
      })();
      expect((await closing).statusCode).toBe(201);
      going = false;
      await chatter;
      await new Promise((r) => setTimeout(r, 700));
      if (!askerSees.events.includes("friend.request.updated")) lost.theirs++;
      lost.uninvolved += 2 * sent - bSees.events.length;
      askerSees.socket.close();
      bSees.socket.close();
    }
    console.log("F2", count, JSON.stringify({ rounds, ...lost }));
  }, 60_000);
});
