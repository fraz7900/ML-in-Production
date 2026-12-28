// T-052 S6a, fresh Opus (O), round 1: every real writer is stopped at its INSERT on its own connection. Meanwhile a second
// connection asks for what the two steps ask for: the account key of D (finish) and the pair key (bare). Then a random race.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { buildApp } from "@src/app.ts";
import { cleanExpiredErasureHashes } from "@src/auth/small-clean.ts";
import { lockAccountForStatus, transact } from "@src/db.ts";
import { Delivery } from "@src/delivery.ts";
import { RateLimiter } from "@src/limits.ts";
import { eraseCallStep } from "@src/safety/erase/call-step.ts";
import { eraseChatStep } from "@src/safety/erase/chat-step.ts";
import { eraseConsentStep } from "@src/safety/erase/consent-step.ts";
import { eraseBarePairStep, finishAccountStep } from "@src/safety/erase/last-step.ts";
import { eraseProfileStep } from "@src/safety/erase/profile-step.ts";
import { makeInvitation } from "@src/staff/codes.ts";
import { callPeople, type Person } from "@src/test-call-ends.ts";
import { isolatedDatabase } from "@src/test-db.ts";
import { roomStub } from "@src/test-room-media.ts";

const say = (text: string) => process.stdout.write(`${text}\n`);

describe("S6a: writers beside the last step", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let parked: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let slow: ReturnType<typeof callPeople>;
  let slowPool: Pool;
  const stub = roomStub();
  const sql = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) => (await suite.pool.query(text, values)).rows as T[];
  let stop: { at: RegExp; reached: () => void; go: Promise<void> } | undefined;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    slowPool = Object.create(suite.pool, { connect: { value: (done?: never) => done ? suite.pool.connect(done)
      : suite.pool.connect().then((db) => Object.create(db, {
        release: { value: (error?: Error) => db.release(error) },
        query: { writable: true, value: async (...args: [string | { text: string }, unknown[]?]) => {
          const text = typeof args[0] === "string" ? args[0] : args[0].text;
          const mine = stop;
          if (mine?.at.test(text)) { stop = undefined; const done = await db.query(...args as [string]); mine.reached(); await mine.go; return done; }
          return db.query(...args as [string]);
        } },
      })) } }) as Pool;
    const push = { standard: async () => undefined, voip: async () => undefined };
    const config = { ...suite.config, FRIEND_CALLS_ENABLED: true, CONSENT_V3_ENABLED: true };
    app = buildApp({ ...suite, media: stub.media, push, config });
    parked = buildApp({ ...suite, pool: slowPool, media: stub.media, push, config });
    people = callPeople(app, suite.pool); slow = callPeople(parked, suite.pool);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 60_000);
  afterAll(async () => { await parked?.close(); await app?.close(); await suite?.close(); vi.restoreAllMocks(); }, 60_000);

  const held = async (work: (db: Parameters<typeof lockAccountForStatus>[0]) => Promise<unknown>) => {
    try {
      await transact(suite.pool, async (db) => { await db.query("SET LOCAL lock_timeout = 150"); await work(db); });
      return "free";
    } catch (error) { return (error as { code?: string }).code === "55P03" ? "held" : `error ${(error as Error).message}`; }
  };
  const accountKey = (who: Person) => held((db) => lockAccountForStatus(db, who.accountId));
  // The pair key alone, as another holder of it would be met: the exclusive P without the two shared A.
  const pairKey = (a: Person, b: Person) => held(async (db) => {
    const { rows } = await db.query("SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[a.accountId, b.accountId]]);
    await db.query("SELECT pg_advisory_xact_lock($1, $2)", [rows[0].lock_seq, rows[1].lock_seq]);
  });
  const ready = async (who: Person) => {
    await sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = $1", [who.accountId]);
    return who;
  };
  const v3 = (who: Person, id: string, enabled: boolean, writer: string, writeSeq: number) => parked.inject({ method: "PUT",
    url: `/v3/friendships/${id}/call-consent`, headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled, writer, op: randomUUID(), writeSeq, base: 0, era: 1 } });
  const request = async (from: Person, to: Person) => (await people.askFriend(from, to)).id;
  const talk = (by: Person, to: Person, on = slow) => on.send("POST", "/v1/talk-requests", by, { kind: "practice", language: "en",
    promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });

  type Act = () => PromiseLike<{ statusCode: number }>;
  type Case = [name: string, at: RegExp, prepare: (d: Person, l: Person) => Promise<Act>];
  const CASES: Case[] = [
    ["message by the other", /INSERT INTO messages/, async (d, l) => { const id = await people.enabled(d, l);
      return () => slow.send("POST", `/v1/friendships/${id}/messages`, l, { friendshipId: id, text: "x" }); }],
    ["message by D", /INSERT INTO messages/, async (d, l) => { const id = await people.enabled(d, l);
      return () => slow.send("POST", `/v1/friendships/${id}/messages`, d, { friendshipId: id, text: "x" }); }],
    ["request to D", /INSERT INTO friend_requests/, async (d, l) => () => slow.send("POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "new_here" })],
    ["accept by the other", /INSERT INTO friendships/, async (d, l) => { const id = await request(d, l);
      return () => slow.send("POST", `/v1/friend-requests/${id}/actions`, l, { requestId: id, action: "accept" }); }],
    ["accept by D", /INSERT INTO friendships/, async (d, l) => { const id = await request(l, d);
      return () => slow.send("POST", `/v1/friend-requests/${id}/actions`, d, { requestId: id, action: "accept" }); }],
    ["v1 consent", /INSERT INTO consents/, async (d, l) => { const id = await people.enabled(d, l);
      return () => slow.send("PUT", `/v1/friendships/${id}/call-consent`, l, { friendshipId: id, enabled: true }); }],
    ["v2 confirm", /UPDATE friendships SET consent_confirmed/, async (d, l) => { const id = await people.enabled(d, l);
      const receipt = (await people.send("GET", `/v2/friendships/${id}/call-consent`, l)).json<{ receipt: string }>().receipt;
      return () => slow.send("POST", `/v2/friendships/${id}/call-consent/confirm`, l, { receipt }); }],
    ["v3 consent", /INSERT INTO consent_writers/, async (d, l) => { const id = await people.enabled(d, l);
      return () => v3(l, id, true, randomUUID(), 1); }],
    ["v3 confirm", /UPDATE consent_owners/, async (d, l) => { const id = await people.enabled(d, l);
      const receipt = (await v3(l, id, true, randomUUID(), 1)).json<{ offer: { receipt: string } }>().offer.receipt;
      return () => slow.send("POST", `/v3/friendships/${id}/call-consent/confirm`, l, { receipt }); }],
    ["friend call", /INSERT INTO calls/, async (d, l) => { const id = await people.enabled(d, l);
      return () => slow.send("POST", "/v1/calls", l, { friendshipId: id }); }],
    ["token", /INSERT INTO call_participants/, async (d, l) => { const id = await people.enabled(d, l);
      const call = (await people.send("POST", "/v1/calls", d, { friendshipId: id })).json<{ id: string }>().id;
      expect((await people.action(l, call, "accept")).statusCode).toBe(200);
      return () => slow.send("POST", `/v1/calls/${call}/token`, l); }],
    ["practice request", /INSERT INTO talk_requests/, async (d, l) => { await ready(d); await ready(l); return () => talk(l, d); }],
    ["practice accept", /INSERT INTO calls/, async (d, l) => { await ready(d); await ready(l);
      const id = (await talk(d, l, people)).json<{ id: string }>().id;
      return () => slow.send("POST", `/v1/talk-requests/${id}/actions`, l, { requestId: id, action: "accept" }); }],
  ];
  it.each(CASES)("%s: both keys are held while the row is not yet committed", async (name, at, prepare) => {
    const [d, l] = [await people.person(), await people.person()];
    const act = await prepare(d, l);
    let reached!: () => void, go!: () => void;
    const there = new Promise<void>((done) => { reached = done; });
    stop = { at, reached, go: new Promise<void>((done) => { go = done; }) };
    const running = Promise.resolve(act());
    const first = await Promise.race([there.then(() => "stopped"), running.then((r) => `answered ${r.statusCode}`)]);
    const keys = [await accountKey(d), await pairKey(d, l)];
    go();
    const status = (await running).statusCode;
    say(`${name}: ${first}, account key ${keys[0]}, pair key ${keys[1]}, then ${status}`);
    expect([first, ...keys]).toEqual(["stopped", "held", "held"]);
    expect(status).toBeLessThan(300);
  });

  it("a code for the newest account of the line, made through an older one, does not hold D's key, and does not matter", async () => {
    const old = await people.person();
    const again = await (await people.closing(old))();
    const d = again.json<Person>();
    expect((await people.send("DELETE", "/v1/account", d)).statusCode).toBe(200);
    let reached!: () => void, go!: () => void;
    const there = new Promise<void>((done) => { reached = done; });
    stop = { at: /INSERT INTO invitations/, reached, go: new Promise<void>((done) => { go = done; }) };
    const running = makeInvitation({ pool: slowPool, delivery: new Delivery(undefined) }, "s1", { days: 3, after: old.accountId });
    await there;
    say(`code through an older account: key of the older ${await accountKey(old)}, of the newest ${await accountKey(d)}`);
    go();
    expect((await running).answer).toBe("done");
  });

  const age = async (who: Person) => {
    await sql("UPDATE accounts SET closed_at = closed_at - interval '700 hours' WHERE id = $1", [who.accountId]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - interval '700 hours', due_at = due_at - interval '700 hours',
      sign_in_kept_until = sign_in_kept_until - interval '700 hours' WHERE account_id = $1`, [who.accountId]);
  };
  const COUNTED = ["friendships", "messages", "consents", "consent_owners", "consent_writers", "consent_ops", "calls", "call_participants",
    "call_attendance", "talk_requests", "friend_requests", "sessions", "files", "file_days"];

  it("random orders of every step for three people of one triangle, at once, with acts of the one who stays", { timeout: 600_000 }, async () => {
    const answers = new Map<string, number>();
    const note = (what: string) => answers.set(what, (answers.get(what) ?? 0) + 1);
    for (let round = 0; round < 25; round++) {
      const [d, e, l] = [await people.person(), await people.person(), await people.person()];
      const pairs = [await people.enabled(d, e), await people.enabled(d, l), await people.enabled(e, l)];
      expect((await Promise.all([d, e].map((who) => people.send("DELETE", "/v1/account", who)))).map((r) => r.statusCode)).toEqual([200, 200]);
      await age(d); await age(e);
      const stamped = async () => {
        for (const who of [d, e]) {
          if (!(await sql("SELECT 1 FROM accounts WHERE id = $1 AND erased_at IS NOT NULL", [who.accountId])).length) continue;
          for (const table of COUNTED) {
            const left = await sql(`SELECT t::text FROM ${table} t WHERE strpos(t::text, $1) > 0 LIMIT 1`, [who.accountId]);
            if (left.length) throw new Error(`erased_at is false: ${table} still names the account`);
          }
        }
      };
      const work: Array<[string, () => Promise<unknown>]> = [
        ...[d, e].flatMap((who): Array<[string, () => Promise<unknown>]> => [
          ["profile", () => eraseProfileStep(suite.pool, who.accountId)],
          ["finish", () => finishAccountStep(suite.pool, who.accountId)],
          ["finish", () => finishAccountStep(suite.pool, who.accountId)],
          ["requests", () => sql("DELETE FROM friend_requests WHERE $1 IN (sender, recipient)", [who.accountId]).then(() => "ok")],
          ["hash", () => cleanExpiredErasureHashes(suite.pool).then(() => "ok")]]),
        ...pairs.flatMap((id): Array<[string, () => Promise<unknown>]> => [
          ["chat", () => eraseChatStep(suite.pool, id).then((r) => r.status)], ["consent", () => eraseConsentStep(suite.pool, id, 1).then((r) => r.status)],
          ["call", () => eraseCallStep(suite.pool, id).then((r) => r.status)], ["bare", () => eraseBarePairStep(suite.pool, id)],
          ["message", () => people.send("POST", `/v1/friendships/${id}/messages`, l, { friendshipId: id, text: "x" }).then((r) => r.statusCode)]]),
        ["block", () => people.block(l, d).then((r) => r.statusCode)], ["request", () => people.send("POST", "/v1/friend-requests", l,
          { to: e.accountId, introPromptId: "new_here" }).then((r) => r.statusCode)],
      ];
      for (let pass = 0; pass < 12; pass++) {
        const order = work.map((item) => [Math.random(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
        for (let at = 0; at < order.length; at += 4) {
          await Promise.all(order.slice(at, at + 4).map(async ([name, run]) => {
            try { note(`${name}: ${String(await run())}`); } catch (error) { note(`${name}: ${(error as { code?: string }).code ?? (error as Error).message}`); }
          }));
          await stamped();
        }
      }
      const done = await sql("SELECT 1 FROM accounts WHERE id = ANY($1) AND erased_at IS NOT NULL", [[d.accountId, e.accountId]]);
      expect(done.length).toBe(2);
      expect((await sql("SELECT 1 FROM friendships WHERE id = ANY($1)", [pairs])).length).toBe(0);
    }
    for (const [what, times] of [...answers].sort()) say(`  ${what} x${times}`);
  });
});
