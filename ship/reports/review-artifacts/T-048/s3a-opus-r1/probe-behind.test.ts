// Reviewer probes (Opus, T-048 S3a round 1): what stays behind of a closed account, what one slow replacement does to others,
// and what the scan rule sees. Goes into src/auth/ of a copy.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { s0Violations } from "../lock-sites.js";
import { idleMedia, PairLockScenario, type User } from "../pair-lock-harness.js";
import { isolatedDatabase } from "../test-db.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
let handles = 0;
const handle = () => `pb_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
const body = (installId: string) =>
  ({ installId, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });

describe("reviewer: what stays behind", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); });
  afterAll(async () => { await db?.close(); });
  const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
    const s = new PairLockScenario(db);
    try { await test(s); } finally { await s.finish(); }
  };
  const phoneUser = async (s: PairLockScenario, phone: string): Promise<User> => {
    const reply = await s.send(s.role("setup"), "POST", "/v1/accounts", undefined, body(phone));
    expect(reply.statusCode).toBe(201);
    return RegisterResponse.parse(reply.json());
  };
  const replace = async (s: PairLockScenario, phone: string) => {
    const asked = await s.send(s.role("setup"), "POST", "/v1/accounts", undefined, body(phone));
    const done = await s.send(s.role("setup"), "POST", "/v1/accounts", undefined, body(phone), { [CLOSE_ACCOUNT_HEADER]: String(asked.headers[HEADER]) });
    expect([asked.statusCode, done.statusCode]).toEqual([409, 201]);
  };

  it.each(["ringing", "accepted"])("B1 a %s call of the closed account, as its friend sees it, beside a block", (state) => scenario(async (s) => {
    const seen: Record<string, unknown> = {};
    for (const end of ["closing", "block"]) {
      const phone = randomUUID();
      const [old, friend] = [await phoneUser(s, phone), await phoneUser(s, randomUUID())];
      const friendship = await s.callEnabled(old, friend);
      const id = `call_${randomUUID()}`;
      await db.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
        VALUES ($1, $2, $3, $4, $5, now(), now() + interval '60 seconds', CASE WHEN $5 = 'accepted' THEN now() END)`,
      [id, friendship, old.accountId, friend.accountId, state]);
      if (end === "closing") await replace(s, phone);
      else expect((await s.send(s.role("setup"), "POST", "/v1/blocks", old, { accountId: friend.accountId })).statusCode).toBeLessThan(504);
      const role = s.role("setup");
      const get = await s.send(role, "GET", `/v1/calls/${id}`, friend);
      const action = state === "ringing"
        ? await s.send(role, "POST", `/v1/calls/${id}/actions`, friend, { callId: id, action: "accept" })
        : await s.send(role, "POST", `/v1/calls/${id}/token`, friend);
      seen[end] = { read: get.json().state, then: [action.statusCode, action.json()] };
    }
    console.log(`CALL ${state}`, JSON.stringify(seen));
    expect(Object.keys(seen)).toHaveLength(2);
  }));

  it("B2 the pending requests in between are as the README says, and run out", () => scenario(async (s) => {
    const phone = randomUUID();
    const [old, a, b] = [await phoneUser(s, phone), await phoneUser(s, randomUUID()), await phoneUser(s, randomUUID())];
    const role = s.role("setup");
    const sent = (await s.send(role, "POST", "/v1/friend-requests", old, { to: a.accountId, introPromptId: "new_here" })).json().id as string;
    const received = (await s.send(role, "POST", "/v1/friend-requests", b, { to: old.accountId, introPromptId: "new_here" })).json().id as string;
    await replace(s, phone);
    const act = async (user: User, id: string, action: string) =>
      (await s.send(role, "POST", `/v1/friend-requests/${id}/actions`, user, { requestId: id, action })).statusCode;
    const list = async (user: User) => (await s.send(role, "GET", "/v1/friend-requests", user)).json().items[0].status as string;
    expect([await list(a), await act(a, sent, "accept"), await act(a, sent, "decline"), await list(b), await act(b, received, "cancel")])
      .toEqual(["pending", 404, 404, "pending", 404]);
    await db.pool.query("UPDATE friend_requests SET expires_at = clock_timestamp() WHERE id = ANY($1)", [[sent, received]]);
    expect([await list(a), await list(b)]).toEqual(["expired", "expired"]);
    expect((await s.send(role, "POST", "/v1/blocks", a, { accountId: old.accountId })).statusCode).toBe(204);
  }));

  it("B3 one slow replacement: the others that wait take the connections of everybody", async () => {
    const pool = createAppPool(db.config.DATABASE_URL, 8, "opus_b3");
    const app = buildApp({ ...db, pool, media: idleMedia });
    const holder = new Pool({ connectionString: db.config.DATABASE_URL, max: 1 });
    try {
      const register = (phone: string) => app.inject({ method: "POST", url: "/v1/accounts", payload: body(phone) });
      const phones = Array.from({ length: 9 }, () => randomUUID());
      const users: User[] = [];
      for (const phone of phones) users.push(RegisterResponse.parse((await register(phone)).json()));
      const client = await holder.connect();
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE id = $1", [users[0]!.accountId]);
      const started = Date.now();
      const timed = async (what: Promise<{ statusCode: number }>) => { const { statusCode } = await what; return [statusCode, Date.now() - started]; };
      const slow = timed(register(phones[0]!));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const waiting = phones.slice(1, 8).map((phone) => timed(register(phone)));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const reads = Array.from({ length: 3 }, () => timed(app.inject({ method: "GET", url: "/v1/me/call-settings",
        headers: { authorization: `Bearer ${users[8]!.sessionToken}` } })));
      const fresh = timed(register(randomUUID()));
      const result = { slow: await slow, waiting: await Promise.all(waiting), reads: await Promise.all(reads), fresh: await fresh };
      await client.query("ROLLBACK");
      client.release();
      console.log("SLOW", JSON.stringify(result));
      expect(result.slow[0]).toBe(503);
      expect(result.slow[1]).toBeLessThan(5_700);
    } finally {
      await app.close();
      await pool.end();
      await holder.end();
    }
  }, 20_000);

  it("B4 which ways to take the two keys the scan rule sees", () => {
    const files = ["db.ts", "chat.ts", "auth/replace.ts"];
    const sources = new Map(files.map((file) => [file, readFileSync(new URL(`../${file}`, import.meta.url), "utf8")]));
    const ways: Record<string, string> = {
      "literal (0, $1)": `await db.query("SELECT pg_advisory_xact_lock(0, $1)", [1]);`,
      "the style of lockPairKeys, ($1, $2) with [0, seq]": `await db.query("SELECT pg_advisory_xact_lock($1, $2)", [0, seq]);`,
      "($1, $2) with [0, 0]": `await db.query("SELECT pg_advisory_xact_lock($1, $2)", [0, 0]);`,
      "constant in a template": "await db.query(`SELECT pg_advisory_xact_lock(${ZERO}, 0)`);",
      "upper case": `await db.query("SELECT PG_ADVISORY_XACT_LOCK(0, 0)");`,
      "second key inside lockAccountForStatus's file, other helper": `await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts");`,
    };
    for (const [way, statement] of Object.entries(ways)) {
      const changed = new Map(sources);
      changed.set("chat.ts", `${sources.get("chat.ts")!}\nexport async function other(db: PoolClient, seq: number) { ${statement} }\n`);
      const found = s0Violations(changed).filter((violation) => violation.file === "chat.ts").map((violation) => violation.rule);
      console.log("SCAN", way, "->", JSON.stringify(found));
    }
  });
});
