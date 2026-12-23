// Reviewer probe (T-041 S5b, Opus r1). One table: call moment x cause x asker, for the token and the accept.
// For each cell: reply (all headers but date), log codes, statements of the app, waits for a held call row, LiveKit probes, state after.
// The same file runs in a copy of the base and of the head; compare.py compares the two outputs.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { acceptDigest } from "./calls/accept-session.js";
import { isolatedDatabase } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

interface Person { accountId: string; sessionToken: string }
interface Seeded { id: string; caller: Person; callee: Person; other: Person; friendshipId: string | null }
const APP = `s5b_probe_${randomUUID().slice(0, 8)}`;
const proto = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
const original = proto.query;
const hash = (p: Person) => createHash("sha256").update(p.sessionToken).digest("hex");

describe("matrix", { timeout: 110_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let pool: pg.Pool;
  let statements: string[] | undefined;
  const stub = roomStub();
  const lines: string[] = [];
  const out: Record<string, unknown> = {};
  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = new pg.Pool({ connectionString: suite.config.DATABASE_URL, application_name: APP, max: 4 });
    const push = { standard: async () => undefined, voip: async () => undefined };
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool, redisPrefix: suite.redisPrefix,
      media: stub.media, push, log: (line) => lines.push(line) });
    await app.ready();
    proto.query = function (this: { connectionParameters?: { application_name?: string } }, ...args: unknown[]) {
      if (statements && this.connectionParameters?.application_name === APP) {
        const first = args[0] as string | { text: string };
        statements.push((typeof first === "string" ? first : first.text).replace(/\s+/g, " ").trim().slice(0, 90));
      }
      return original.apply(this, args);
    };
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 30_000);
  afterAll(async () => {
    proto.query = original;
    writeFileSync(process.env.PROBE_OUT!, JSON.stringify(out, null, 1));
    await app?.close(); await pool?.end(); await suite?.close();
  }, 30_000);

  async function session(accountId: string): Promise<Person> {
    const p = { accountId, sessionToken: `yr1_${randomBytes(32).toString("base64url")}` };
    await sql("INSERT INTO sessions VALUES ($1, $2, clock_timestamp() + interval '1 day')", [hash(p), accountId]);
    return p;
  }
  async function register(): Promise<Person> {
    const accountId = newOpaqueId("acct");
    const handle = `mx${randomUUID().replaceAll("-", "").slice(0, 14).replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!)}`;
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult, email_confirmed_at) VALUES ($1,$2,'2026-12-16',true,clock_timestamp())",
      [accountId, handle]);
    return session(accountId);
  }

  type Moment = "ringing" | "ranOut" | "accepted" | "pastDeadline" | "ended" | "cancelled" | "declined" | "expired"
    | "cleanup" | "noRoom" | "pending";
  async function friend(moment: Moment): Promise<Seeded> {
    const [caller, callee] = [await register(), await register()];
    const other = await session(callee.accountId);
    const [a, b] = [caller.accountId, callee.accountId].sort();
    const friendshipId = newOpaqueId("fshp");
    await sql("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,clock_timestamp() - interval '2 days',clock_timestamp() - interval '1 day')",
      [friendshipId, a, b]);
    await sql("INSERT INTO consents (friendship_id, account_id) VALUES ($1,$2),($1,$3)", [friendshipId, a, b]);
    const id = newOpaqueId("call");
    const state = moment === "ranOut" ? "ringing" : ["accepted", "pastDeadline", "cleanup", "noRoom", "pending"].includes(moment) ? "accepted" : moment;
    const back = moment === "ranOut" || moment === "expired" ? "2 minutes" : moment === "pastDeadline" ? "2 days" : "2 seconds";
    const live = state === "accepted";
    const nonce = newOpaqueId("room");
    const sid = `RM_${randomUUID()}`;
    await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at, accept_session_digest,
        room_ready_at, room_provisioned_once, room_nonce, room_sid)
      VALUES ($1,$2,$3,$4,$5, clock_timestamp() - $6::interval, clock_timestamp() - $6::interval + interval '60 seconds',
        CASE WHEN $7 THEN clock_timestamp() - $6::interval END, $8, CASE WHEN $9 THEN clock_timestamp() END, $9, $10, $11)`,
    [id, friendshipId, caller.accountId, callee.accountId, state, back, live, live ? acceptDigest(id, hash(callee)) : null,
      live && moment !== "noRoom", live ? nonce : null, live ? sid : null]);
    if (live) stub.rooms.set(id, { nonce, sid });
    if (moment === "cleanup") await sql("INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, clock_timestamp() + interval '1 hour')", [id]);
    if (moment === "pending") {
      await sql("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,$2,'repair','ambiguous')", [id, newOpaqueId("room")]);
    }
    return { id, caller, callee, other, friendshipId };
  }
  async function practice(moment: Moment): Promise<Seeded> {
    const [caller, callee] = [await register(), await register()];
    const other = await session(callee.accountId);
    const nonce = newOpaqueId("room");
    const sid = `RM_${randomUUID()}`;
    const ended = moment === "ended";
    const late = moment === "pastDeadline";
    const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { roomNonce: nonce, roomSid: sid, roomReadyAt: new Date(),
      ...(ended ? { state: "ended", endedAt: new Date(), endKind: "hangup" } : {}),
      ...(late ? { createdAt: new Date(Date.now() - 2_400_000), acceptedAt: new Date(Date.now() - 2_400_000), plannedEndAt: new Date(Date.now() - 60_000) } : {}) });
    await sql(`UPDATE calls SET room_provisioned_once = true, accept_session_digest = CASE WHEN state = 'accepted' THEN $2 END WHERE id = $1`,
      [callId, acceptDigest(callId, hash(callee))]);
    stub.rooms.set(callId, { nonce, sid });
    return { id: callId, caller, callee, other, friendshipId: null };
  }

  // `me` asks, `them` is the source of the cause.
  type Cause = (c: Seeded, them: Person, me: Person) => Promise<unknown>;
  const causes: Record<string, Cause> = {
    none: async () => undefined,
    theyBlocked: (_c, them, me) => sql("INSERT INTO blocks (blocker, target) VALUES ($1,$2)", [them.accountId, me.accountId]),
    iBlocked: (_c, them, me) => sql("INSERT INTO blocks (blocker, target) VALUES ($1,$2)", [me.accountId, them.accountId]),
    theySuspended: (_c, them) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [them.accountId]),
    theyBanned: (_c, them) => sql("UPDATE accounts SET status = 'banned' WHERE id = $1", [them.accountId]),
    theyNotAdult: (_c, them) => sql("UPDATE accounts SET declared_adult = false WHERE id = $1", [them.accountId]),
    theyWithdrew: (c, them) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [c.friendshipId, them.accountId]),
    iWithdrew: (c, _them, me) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [c.friendshipId, me.accountId]),
    unfriended: (c) => sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [c.friendshipId]),
    cold: (c) => sql("UPDATE friendships SET warmed_up_at = NULL, since = clock_timestamp() WHERE id = $1", [c.friendshipId]),
    mySignInEnded: (_c, _them, me) => sql("DELETE FROM sessions WHERE account_id = $1", [me.accountId]),
    iSuspended: (_c, _them, me) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [me.accountId]),
    myReceivingOff: (_c, _them, me) => sql("UPDATE accounts SET receive_calls = false WHERE id = $1", [me.accountId]),
  };
  const practiceCauses = ["none", "theyBlocked", "iBlocked", "theySuspended", "theyNotAdult", "mySignInEnded", "iSuspended"];

  async function observe(call: Seeded, me: Person, what: "token" | "accept", hold: boolean) {
    const from = lines.length;
    const probes = stub.probes();
    const ran: string[] = [];
    let waited = false;
    let done = false;
    const holder = hold ? await suite.pool.connect() : undefined;
    try {
      let pid = 0;
      if (holder) {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
        pid = ((await holder.query("SELECT pg_backend_pid() AS pid")).rows[0] as { pid: number }).pid;
      }
      statements = ran;
      const headers = { authorization: `Bearer ${me.sessionToken}` };
      const pending = Promise.resolve(what === "token"
        ? app.inject({ method: "POST", url: `/v1/calls/${call.id}/token`, headers })
        : app.inject({ method: "POST", url: `/v1/calls/${call.id}/actions`, headers, payload: { callId: call.id, action: "accept" } }))
        .finally(() => { done = true; });
      if (holder) {
        while (!done && !waited) {
          waited = Boolean((await sql("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount);
          await new Promise((resolve) => setTimeout(resolve, 3));
        }
        await holder.query("ROLLBACK");
      }
      const reply = await pending;
      statements = undefined;
      const body = reply.json<{ error?: string; token?: string; state?: string }>();
      for (let turn = 0; lines.length === from && turn < 200; turn += 1) await new Promise((resolve) => setTimeout(resolve, 2));
      const logs = lines.slice(from).map((line) => JSON.parse(line) as Record<string, unknown>);
      const row = (await sql("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0] as { state: string };
      return { status: reply.statusCode, body: body.token ? { token: true } : body.error ? body : { state: body.state },
        headers: Object.fromEntries(Object.entries(reply.headers).filter(([k]) => k !== "date" && (reply.statusCode >= 400 || k !== "content-length"))),
        log: logs.map((entry) => entry.error ?? "-"), logKeys: [...new Set(logs.flatMap((entry) => Object.keys(entry)))].sort(),
        waited, probes: stub.probes() - probes, statements: ran, after: row.state };
    } finally {
      statements = undefined;
      if (holder) { await holder.query("ROLLBACK").catch(() => undefined); holder.release(); }
    }
  }

  async function cell(kind: "friend" | "practice", moment: Moment, cause: string, asker: "caller" | "callee" | "other", what: "token" | "accept", hold: boolean) {
    const call = kind === "friend" ? await friend(moment) : await practice(moment);
    const me = call[asker];
    const them = asker === "caller" ? call.callee : call.caller;
    await causes[cause]!(call, them, me);
    out[[what, kind, moment, cause, asker, hold ? "held" : "free"].join("/")] = await observe(call, me, what, hold);
  }

  const moments: Moment[] = ["ringing", "ranOut", "accepted", "pastDeadline", "ended", "cancelled", "declined", "expired", "cleanup", "noRoom", "pending"];
  it("token, friend", async () => {
    for (const moment of moments) for (const cause of Object.keys(causes).filter((c) => c !== "myReceivingOff")) {
      for (const asker of ["caller", "callee", "other"] as const) await cell("friend", moment, cause, asker, "token", false);
    }
  });
  it("token, friend, the call row is held", async () => {
    for (const moment of ["ringing", "accepted", "ended", "cancelled", "declined", "expired"] as const) {
      for (const cause of ["none", "theyBlocked", "theySuspended", "theyWithdrew", "unfriended"]) {
        for (const asker of ["caller", "callee"] as const) await cell("friend", moment, cause, asker, "token", true);
      }
    }
  });
  it("token, practice", async () => {
    for (const moment of ["accepted", "pastDeadline", "ended"] as const) for (const cause of practiceCauses) {
      for (const asker of ["caller", "callee", "other"] as const) await cell("practice", moment, cause, asker, "token", false);
    }
  });
  it("accept, friend", async () => {
    for (const moment of moments) for (const cause of Object.keys(causes)) {
      for (const asker of ["caller", "callee"] as const) await cell("friend", moment, cause, asker, "accept", false);
    }
    expect(Object.keys(out).length).toBeGreaterThan(500);
  });
});
