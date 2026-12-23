// Reviewer probes (Opus, T-048 S3b round 1): can a blocked person come back; the limit; the two slots.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Admission } from "../admission.js";
import { buildApp, createAppPool } from "../app.js";
import { deadlineAfter } from "./deadline.js";
import { Delivery } from "../delivery.js";
import { s0Violations } from "../lock-sites.js";
import { isolatedDatabase } from "../test-db.js";
import { registrar } from "./replace.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
let handles = 0;
const handle = () => `pc_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

describe("reviewer S3b", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  beforeAll(async () => { db = await isolatedDatabase(); app = buildApp({ ...db }); redis = new Redis(db.config.REDIS_URL); });
  afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });

  const forget = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  const register = (phone: string, close?: string, name = handle()) => app.inject({ method: "POST", url: "/v1/accounts",
    headers: close === undefined ? {} : { [CLOSE_ACCOUNT_HEADER]: close },
    payload: { installId: phone, handle: name, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  const move = async (phone: string): Promise<RegisterResponse> => {
    await forget();
    const first = await register(phone);
    if (first.statusCode === 201) return RegisterResponse.parse(first.json());
    expect(first.statusCode, first.body).toBe(409);
    const second = await register(phone, String(first.headers[HEADER]));
    expect(second.statusCode, second.body).toBe(201);
    return RegisterResponse.parse(second.json());
  };
  const send = (user: RegisterResponse, url: string, payload: object) => app.inject({ method: "POST", url, payload,
    headers: { authorization: `Bearer ${user.sessionToken}` } });
  const block = async (by: RegisterResponse, of: RegisterResponse) =>
    expect((await send(by, "/v1/blocks", { accountId: of.accountId })).statusCode).toBe(204);
  const ask = async (from: RegisterResponse, to: RegisterResponse) =>
    (await send(from, "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" })).statusCode;

  it("A1 both people move on in turn, five times: neither ever reaches the other, blocks grow by pairs only", async () => {
    const phones = [randomUUID(), randomUUID()] as const;
    let [x, o] = [await move(phones[0]), await move(phones[1])];
    await block(x, o);
    for (let turn = 0; turn < 5; turn++) {
      if (turn % 2 === 0) o = await move(phones[1]); else x = await move(phones[0]);
      expect([turn, await ask(o, x), await ask(x, o)]).toEqual([turn, 404, 404]);
    }
    const both = await Promise.all([forget().then(() => register(phones[0])), register(phones[1])]);
    [x, o] = both.map((reply) => RegisterResponse.parse(reply.json())) as [RegisterResponse, RegisterResponse];
    expect([await ask(o, x), await ask(x, o)]).toEqual([404, 404]);
    const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM blocks");
    console.log("A1 rows of one block after 7 moves:", rows[0]);
  });

  it("A2 blocks and replacements thrown at each other: every block that landed before the closing is on the new account", async () => {
    for (let round = 0; round < 8; round++) {
      await forget();
      const phone = randomUUID();
      const o = await move(phone);
      const people = [await move(randomUUID()), await move(randomUUID()), await move(randomUUID())];
      const all = await Promise.all([
        ...people.map(async (person, index) => { await new Promise((r) => setTimeout(r, (index * round) % 9)); return block(person, o); }),
        new Promise((r) => setTimeout(r, round % 5)).then(() => register(phone)),
      ]);
      const n = RegisterResponse.parse((all.at(-1) as Awaited<ReturnType<typeof register>>).json());
      const { rows } = await db.pool.query<{ old: number; new: number }>(`SELECT
        (SELECT count(*)::int FROM blocks WHERE target = $1) AS old, (SELECT count(*)::int FROM blocks WHERE target = $2) AS new`,
      [o.accountId, n.accountId]);
      console.log("A2", round, JSON.stringify(rows[0]));
      expect(rows[0]!.old).toBe(3);
    }
  });

  it("A3 the late block is a gap (named in the README, S4)", async () => {
    const phone = randomUUID();
    const [x, o] = [await move(randomUUID()), await move(phone)];
    const n = await move(phone);
    await block(x, o);
    console.log("A3 the new account asks somebody who blocked the closed one:", await ask(n, x));
  });

  it("A4 a restriction that has run out is copied with its past end", async () => {
    const phone = randomUUID();
    const o = await move(phone);
    await db.pool.query("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', now() - interval '1 day')", [o.accountId]);
    const n = await move(phone);
    const { rows } = await db.pool.query("SELECT restricted_until < now() AS past FROM call_kind_restrictions WHERE account_id = $1", [n.accountId]);
    expect(rows).toEqual([{ past: true }]);
  });

  it("C1 the limit: a phone whose third account only declined is refused, with nothing that says for how long", async () => {
    const phone = randomUUID();
    const other = await move(randomUUID());
    for (let turn = 0; turn < 2; turn++) { const mine = await move(phone); expect(await ask(mine, other)).toBe(201); }
    const third = await move(phone);
    await forget();
    const asked = await send(other, "/v1/friend-requests", { to: third.accountId, introPromptId: "new_here" });
    await send(third, `/v1/friend-requests/${asked.json().id as string}/actions`, { requestId: asked.json().id, action: "decline" });
    await forget();
    const reply = await register(phone);
    console.log("C1", reply.statusCode, reply.body, JSON.stringify({ retry: reply.headers["retry-after"], cache: reply.headers["cache-control"] }));
    expect(reply.statusCode).toBe(429);
  });

  it("D1 the slots after 400 random waits, time-outs and hang-ups: never more than two, none lost", async () => {
    const slots = new Admission(2);
    let [active, most, ran] = [0, 0, 0];
    await Promise.all(Array.from({ length: 400 }, async (_, index) => {
      await new Promise((r) => setTimeout(r, (index * 7) % 60));
      const abort = new AbortController();
      if (index % 3 === 0) setTimeout(() => abort.abort(), (index * 5) % 40);
      try {
        const release = await slots.acquire("replacement", abort.signal, deadlineAfter((index * 11) % 90));
        most = Math.max(most, ++active); ran++;
        await new Promise((r) => setTimeout(r, index % 4));
        active--; release();
      } catch (error) { expect(error).toMatchObject({ code: "internal" }); }
    }));
    console.log("D1", JSON.stringify({ ran, most, active }));
    expect([most, active]).toEqual([2, 0]);
    const free = await Promise.all([1, 2].map(() => slots.acquire("replacement", new AbortController().signal, deadlineAfter(5))));
    free.forEach((release) => release());
  });

  it("D2 a pool that cannot connect, a lost connection and a budget of no time give the slot back", async () => {
    const phone = randomUUID();
    await move(phone);
    const pool = createAppPool(db.config.DATABASE_URL, 3, `d2_${db.redisPrefix}`.slice(0, 60));
    pool.on("error", () => undefined);
    const input = { installHash: sha256(phone), handle: handle(), clientVersion: "1.0.0", termsVersion: "2026-12-16", closeAccount: undefined };
    const run = registrar(pool, new Delivery(undefined, () => undefined), "s".repeat(32));
    const signal = new AbortController().signal;
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE install_hash = $1", [input.installHash]);
    for (let turn = 0; turn < 3; turn++) {
      const going = run(input, signal, 2_000).then((r) => r.kind, (error: Error) => error.constructor.name);
      await new Promise((r) => setTimeout(r, 150));
      await db.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [`d2_${db.redisPrefix}`.slice(0, 60)]);
      console.log("D2 terminated:", await going);
    }
    for (const budget of [0, 1, 2, 3]) await expect(run(input, signal, budget)).rejects.toMatchObject({ code: "internal" });
    await holder.query("COMMIT");
    holder.release();
    expect((await run(input, signal)).kind).toBe("created");
    await pool.end();
  });

  it("D3 first registrations that want the handle of a replacement under way wait with a connection", async () => {
    const appName = `d3_${db.redisPrefix}`.slice(0, 60);
    const pool = createAppPool(db.config.DATABASE_URL, 4, appName);
    const small = buildApp({ ...db, pool });
    const post = (phone: string, name: string) => small.inject({ method: "POST", url: "/v1/accounts",
      payload: { installId: phone, handle: name, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    const phone = randomUUID();
    await move(phone);
    const reader = await move(randomUUID());
    await forget();
    const wanted = handle();
    // Stands for the time a large copy takes, for at most 3 seconds.
    const slow = await db.pool.connect();
    await slow.query("BEGIN");
    await slow.query("LOCK TABLE blocks IN SHARE MODE");
    const waiting = async () => (await db.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [appName])).rows[0]!.n;
    const first = post(phone, wanted);
    while (await waiting() < 1) await new Promise((r) => setTimeout(r, 10));
    const others = [1, 2, 3].map(() => post(randomUUID(), wanted));
    while (await waiting() < 4) await new Promise((r) => setTimeout(r, 10));
    const started = Date.now();
    const uninvolved = await small.inject({ method: "GET", url: "/v1/me/call-settings", headers: { authorization: `Bearer ${reader.sessionToken}` } });
    console.log("D3 uninvolved while three wait for the handle:", uninvolved.statusCode, Date.now() - started, "ms");
    await slow.query("COMMIT");
    slow.release();
    console.log("D3", (await first).statusCode, (await Promise.all(others)).map((r) => r.statusCode));
    await small.close();
    await pool.end();
  });

  it("E1 which spellings the scan refuses", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const root = new URL("../", import.meta.url);
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const sources = new Map(files.map((file) => [file, readFileSync(new URL(file, root), "utf8")]));
    const base = s0Violations(sources).length;
    const spellings: Record<string, string> = {
      plain: 'export async function a(db: PoolClient) { await db.query("SELECT pg_advisory_xact_lock($1, $2)", [0, 1]); }',
      try: 'export async function a(db: PoolClient) { await db.query("SELECT pg_try_advisory_xact_lock($1, $2)", [0, 1]); }',
      constant: 'const TAKE = "SELECT pg_advisory_xact_lock($1, $2)";',
      columns: 'export async function a(db: PoolClient) { await db.query("SELECT pg_advisory_xact_lock(a.lock_seq, b.lock_seq) FROM accounts a, accounts b"); }',
      zeroAndColumn: 'export async function a(db: PoolClient) { await db.query("SELECT pg_advisory_xact_lock(0, a.lock_seq) FROM accounts a"); }',
      valueAndColumn: 'export async function a(db: PoolClient) { await db.query("SELECT pg_advisory_xact_lock($1, a.lock_seq) FROM accounts a", [0]); }',
      cast: 'export async function a(db: PoolClient) { await db.query("SELECT pg_advisory_xact_lock(CAST($1 AS int), $2)", [0, 1]); }',
      shared: 'export async function a(db: PoolClient) { await db.query("SELECT pg_advisory_xact_lock_shared($1, $2)", [0, 1]); }',
    };
    for (const [name, code] of Object.entries(spellings)) {
      const changed = new Map(sources).set("chat.ts", `${sources.get("chat.ts")!}\n${code}\n`);
      console.log("E1", name, s0Violations(changed).length - base);
    }
    expect(base).toBe(0);
  });
});
void Pool;
