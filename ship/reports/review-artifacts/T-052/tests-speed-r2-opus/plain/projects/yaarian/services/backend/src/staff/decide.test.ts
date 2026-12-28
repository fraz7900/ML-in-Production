// T-053 K2: staff decisions against a running server, taken by "another process": their own pool and delivery.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { againOn503, callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { idleMedia } from "../pair-lock-harness.js";
import { bareText } from "../test-talk-bare.js";
import { ban, lift, preserve, suspend, type DecisionServices } from "./decide.js";
import { ENDED_CHANNEL, sayEnded } from "./tell.js";

describe.skipIf(skipDbTests)("staff decisions (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let outside: Pool;
  let services: DecisionServices;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const RULES = { reason: "rules", until: "until_lifted" } as const;

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      maintenance: true, log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    outside = createAppPool(suite.config.DATABASE_URL, 2);
    services = { pool: outside, delivery: new Delivery(undefined) };
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await outside?.end();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  async function two(): Promise<[Person, Person]> {
    const made: [Person, Person] = [await people.person(), await people.person()];
    await sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      [made.map((one) => one.accountId)]);
    return made;
  }
  const askPractice = (from: Person, to: Person) => people.send("POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const askBoth = async (from: Person, to: Person) => {
    await people.askFriend(from, to);
    expect((await askPractice(from, to)).statusCode).toBeLessThan(300);
  };
  const stored = async (id: string) => (await sql("SELECT status, status_reason, suspended_until FROM accounts WHERE id = $1", [id]))[0];
  const requests = async (id: string) => [
    (await sql("SELECT status FROM friend_requests WHERE sender = $1 OR recipient = $1", [id])).map((row) => row.status),
    (await sql("SELECT status FROM talk_requests WHERE requester = $1 OR recipient = $1", [id])).map((row) => row.status)];
  const lines = async (id: string) => (await sql("SELECT action FROM staff_log WHERE account_id = $1 ORDER BY n", [id]))
    .map((row) => row.action as string);

  // What `viewer` reads and is answered, without what differs from one pair to the next.
  async function seen(viewer: Person, gone: Person) {
    // The ended requests are in no list: each is read by its id, and acted on.
    const both = [viewer.accountId, gone.accountId];
    const [talk] = await sql("SELECT id, requester FROM talk_requests WHERE requester = ANY($1) AND recipient = ANY($1)", [both]);
    const [friend] = await sql("SELECT id, sender, status FROM friend_requests WHERE sender = ANY($1) AND recipient = ANY($1)", [both]);
    const act = (path: string, requestId: string, by: string) => people.send("POST", `/v1/${path}/${requestId}/actions`, viewer,
      { requestId, action: by === viewer.accountId ? "cancel" : "decline" });
    const replies = [await people.send("GET", `/v1/talk-requests/${talk.id}`, viewer),
      await act("talk-requests", talk.id, talk.requester), await act("friend-requests", friend.id, friend.sender),
      await people.send("GET", "/v1/friend-requests", viewer), await people.send("GET", "/v1/talk-requests", viewer),
      await people.send("GET", "/v1/friendships", viewer), await people.send("GET", `/v1/profiles/${gone.accountId}`, viewer),
      await askPractice(viewer, gone),
      await people.send("POST", "/v1/friend-requests", viewer, { to: gone.accountId, introPromptId: "new_here" })];
    return [friend.status, ...replies.map((reply) => [reply.statusCode, bareText(reply.body.replace(/freq_[\w-]+/g, "freq"))])];
  }

  const leaves = {
    "is suspended": async (gone: Person) => expect(await suspend(services, "s1", gone.accountId, RULES)).toEqual({ answer: "done" }),
    // T-052 E4: the person deletes the account themselves.
    "deletes": async (gone: Person) => expect((await people.send("DELETE", "/v1/account", gone)).statusCode).toBe(200),
  };

  it.each([["the viewer asked", "is suspended"], ["the viewer was asked", "is suspended"],
    ["the viewer asked", "deletes"], ["the viewer was asked", "deletes"]] as const)(
    "looks to the other person as a block does: %s, the other %s", async (direction, how) => {
      const [[blockedView, blocker], [view, gone]] = [await two(), await two()];
      for (const [viewer, other] of [[blockedView, blocker], [view, gone]] as const) {
        await (direction === "the viewer asked" ? askBoth(viewer, other) : askBoth(other, viewer));
      }
      expect((await people.block(blocker, blockedView)).statusCode).toBe(204);
      await leaves[how](gone);
      expect(await seen(view, gone)).toEqual(await seen(blockedView, blocker));
    });

  // T-052 E4: the events too, for open requests and for the person in a ringing or running call.
  it.each(["requests", "ringing", "accepted"] as const)("tells of a deletion as of a block: %s", async (what) => {
    const pair = async (): Promise<[Person, Person]> => {
      if (what !== "requests") {
        const { caller, callee } = await people.friendCall(what);
        return [callee, caller];
      }
      const [viewer, other] = await two();
      await askBoth(viewer, other);
      return [viewer, other];
    };
    const [[blockedView, blocker], [view, gone]] = [await pair(), await pair()];
    const [blocked, deleted] = [await listen(blockedView, blocker), await listen(view, gone)];
    await people.block(blocker, blockedView);
    await leaves.deletes(gone);
    await expect.poll(() => blocked.frames.length, { timeout: 5_000 }).toBeGreaterThan(what === "requests" ? 1 : 0);
    await new Promise((resolve) => setTimeout(resolve, 300)); // nothing more comes
    expect(deleted.frames.map((one) => one.frame)).toEqual(blocked.frames.map((one) => one.frame));
    blocked.socket.terminate();
    deleted.socket.terminate();
  });

  // The frames of `viewer`'s socket that tell of an end, without what differs from one pair to the next.
  async function listen(viewer: Person, other: Person) {
    const frames: { at: number; frame: string }[] = [];
    const socket = await app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${viewer.sessionToken}` } });
    socket.on("message", (data: Buffer) => {
      const body = JSON.parse(data.toString()) as { eventId: string; type: string; request?: { status: string } };
      // Only what tells of an end: the event of a ring that is still being sent may arrive after the socket is open.
      if (body.request?.status === "pending" || body.type === "call.ringing") return;
      frames.push({ at: Date.now(), frame: JSON.stringify({ ...body, eventId: undefined }).replaceAll(viewer.accountId, "VIEWER")
        .replaceAll(other.accountId, "OTHER").replace(/(freq|treq|call|fshp)_[\w-]+/g, "$1")
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time") });
    });
    return { frames, socket };
  }

  // As the command will: a process of its own, with nothing shared but the database. `at` is when it had committed.
  async function byCommand(accountId: string) {
    const { stdout } = await promisify(execFile)(process.execPath,
      ["--import", "tsx", "src/staff/test-decide-command.ts", accountId],
      { cwd: fileURLToPath(new URL("../..", import.meta.url)), env: { ...process.env, DECIDE_DATABASE_URL: suite.config.DATABASE_URL } });
    return JSON.parse(stdout) as { answer: string; at: number };
  }

  it.each(["the viewer asked", "the viewer was asked"])("tells the other from another process as a block does: %s", async (direction) => {
    const [[blockedView, blocker], [suspendedView, gone]] = [await two(), await two()];
    for (const [viewer, other] of [[blockedView, blocker], [suspendedView, gone]] as const) {
      await (direction === "the viewer asked" ? askBoth(viewer, other) : askBoth(other, viewer));
    }
    const [blocked, suspended] = [await listen(blockedView, blocker), await listen(suspendedView, gone)];
    const began = Date.now();
    expect((await people.block(blocker, blockedView)).statusCode).toBe(204);
    await expect.poll(() => blocked.frames.length, { timeout: 5_000 }).toBe(2);
    const { answer, at } = await byCommand(gone.accountId);
    expect(answer).toBe("done");
    await expect.poll(() => suspended.frames.length, { timeout: 5_000 }).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 300)); // nothing more comes
    expect(suspended.frames.map((one) => one.frame)).toEqual(blocked.frames.map((one) => one.frame));
    expect(suspended.frames.map((one) => JSON.parse(one.frame).type)).toEqual(["friend.request.updated", "talk.request.updated"]);
    const took = [blocked.frames[1]!.at - began, suspended.frames[1]!.at - at];
    console.info("milliseconds after a block, after a decision", took);
    expect(took[1]).toBeLessThan(2_000);
    blocked.socket.terminate();
    suspended.socket.terminate();
  });

  // The server's own pool: a decision inside its process takes the same way, so each event goes out once.
  it.each(["asked", "was asked"])("tells each end once, to the other only, and only what is stored: the barred person %s", async (side) => {
    const [gone, other] = await two();
    await (side === "asked" ? askBoth(gone, other) : askBoth(other, gone)); // F-T-053-259
    const [still, asked] = await two();
    await askBoth(still, asked);
    const { socket } = await listen(other, gone); // the server listens from the first socket on
    const events = vi.spyOn(Delivery.prototype, "event");
    events.mockClear();
    // In the order sent: friend first, as after a block.
    const ends = () => events.mock.calls.flatMap(([to, body]) => "request" in body && body.request.status !== "pending"
      ? [`${body.type} ${to.join()}`] : []);
    const once = [`friend.request.updated ${other.accountId}`, `talk.request.updated ${other.accountId}`];
    const inside = { pool: suite.pool, delivery: new Delivery(undefined) };
    // Its line fails after the ends were said: all of it is rolled back, and nothing is said.
    expect(await ban(inside, "SECRET", gone.accountId, { reason: "rules" })).toEqual({ answer: "not_stored" });
    await ban(inside, "s1", gone.accountId, { reason: "rules" });
    await expect.poll(ends).toEqual(once);
    const [open] = await sql("SELECT id FROM friend_requests WHERE sender = $1", [still.accountId]);
    const [openTalk] = await sql("SELECT id FROM talk_requests WHERE requester = $1", [still.accountId]);
    events.mockClear();
    for (const message of [`friend:${open.id}`, `talk:${openTalk.id}`, "friend:freq_nobody", "friend:", "account:x", "{}"]) {
      await sql("SELECT pg_notify($1, $2)", [ENDED_CHANNEL, message]);
    }
    // A true message said again, after the others, tells the same once more: by then the others have been read.
    const [done] = await sql("SELECT id FROM friend_requests WHERE sender = $1 OR recipient = $1", [gone.accountId]);
    await sql("SELECT pg_notify($1, $2)", [ENDED_CHANNEL, `friend:${done.id}`]);
    // Every event counts here, also one of a request that is still open.
    await expect.poll(() => events.mock.calls.map(([to, body]) => `${body.type} ${to.join()}`)).toEqual([once[0]]);
    expect(await requests(still.accountId)).toEqual([["pending"], ["pending"]]);
    events.mockRestore();
    socket.terminate();
  });

  it("says more ids than one message takes in several, and nothing when rolled back", async () => {
    const ids = Array.from({ length: 250 }, () => newOpaqueId("freq"));
    const [hearer, sayer] = [await suite.pool.connect(), await suite.pool.connect()];
    const heard: string[] = [];
    // Notifications are per database, which the test files share: only this test's own ids count.
    hearer.on("notification", (notice) => { if (notice.payload!.includes(ids[0]!) || notice.payload!.includes(ids[100]!)
      || notice.payload!.includes(ids[200]!)) heard.push(notice.payload!); });
    try {
      await hearer.query(`LISTEN ${ENDED_CHANNEL}`);
      for (const end of ["ROLLBACK", "COMMIT"]) {
        await sayer.query("BEGIN");
        await sayEnded(sayer, { friend: ids, talk: [] });
        await sayer.query(end);
      }
      await expect.poll(() => heard.length).toBe(3);
      expect(heard.flatMap((message) => message.slice("friend:".length).split(","))).toEqual(ids);
    } finally {
      await hearer.query("UNLISTEN *");
      hearer.release();
      sayer.release();
    }
  });

  it("stores status, end, reason and line together, keeps the sign-in, and brings nothing back", async () => {
    const [gone, other] = await two();
    await askBoth(other, gone);
    const until = new Date("2030-01-01T00:00:00Z");
    expect(await suspend(services, "s1", gone.accountId, { reason: "spam", until })).toEqual({ answer: "done" });
    expect(await stored(gone.accountId)).toEqual({ status: "suspended", status_reason: "spam", suspended_until: until });
    expect(await suspend(services, "s2", gone.accountId, RULES)).toEqual({ answer: "done" });
    expect(await stored(gone.accountId)).toEqual({ status: "suspended", status_reason: "rules", suspended_until: null });
    expect((await people.send("GET", "/v1/account/status", gone)).json()).toMatchObject({ status: "suspended" });
    expect(await ban(services, "s1", gone.accountId, { reason: "harassment" })).toEqual({ answer: "done" });
    expect(await stored(gone.accountId)).toEqual({ status: "banned", status_reason: "harassment", suspended_until: null });
    expect([await ban(services, "s1", gone.accountId, { reason: "spam" }), await suspend(services, "s1", gone.accountId, RULES)])
      .toEqual([{ answer: "already" }, { answer: "banned" }]);
    expect(await lift(services, "s1", gone.accountId)).toEqual({ answer: "done" });
    expect(await lift(services, "s1", gone.accountId)).toEqual({ answer: "already" });
    expect(await stored(gone.accountId)).toEqual({ status: "active", status_reason: null, suspended_until: null });
    expect(await requests(gone.accountId)).toEqual([["declined"], ["withdrawn_staff"]]);
    expect(await lines(gone.accountId)).toEqual(["suspend", "suspend", "ban", "lift"]);
  });

  it("refuses what it cannot do, stores nothing, and lets no database error out", async () => {
    const [gone] = await two();
    for (const until of [new Date(Date.now() - 1_000), new Date("2019-01-01Z"), new Date("+010000-01-01T00:00:00Z"), new Date("x")]) {
      expect(await suspend(services, "s1", gone.accountId, { reason: "rules", until })).toEqual({ answer: "bad_end" });
    }
    expect(await ban(services, "s1", newOpaqueId("acct"), { reason: "rules" })).toEqual({ answer: "not_found" });
    expect(await ban(services, "SECRET", gone.accountId, { reason: "rules" })).toEqual({ answer: "not_stored" });
    // An error of the decision's own statement, whose text would carry the account's row.
    await sql("ALTER TABLE accounts ADD CONSTRAINT k2_no_ban CHECK (status <> 'banned') NOT VALID");
    try {
      expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "not_stored" });
    } finally {
      await sql("ALTER TABLE accounts DROP CONSTRAINT k2_no_ban");
    }
    expect(await stored(gone.accountId)).toMatchObject({ status: "active" });
    expect(await lines(gone.accountId)).toEqual([]);
  });

  it("answers busy within its budget while the account is held, with nothing stored", async () => {
    const [gone, other] = await two();
    await askBoth(gone, other);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE id = $1", [gone.accountId]);
      const began = Date.now();
      expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "busy" });
      expect(Date.now() - began).toBeLessThan(3_500);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect([await stored(gone.accountId), await requests(gone.accountId), await lines(gone.accountId)])
      .toMatchObject([{ status: "active" }, [["pending"], ["pending"]], []]);
  });

  // Both wait for the account's key, the first one first: PostgreSQL then grants it in that order.
  async function inOrder<A, B>(id: string, first: () => PromiseLike<A>, second: () => PromiseLike<B>): Promise<[A, B]> {
    const holder = await suite.pool.connect();
    const waiting = async () => (await sql(`SELECT count(*)::int AS n FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::int
      WHERE a.id = $1 AND l.locktype = 'advisory' AND l.classid = 0 AND NOT l.granted`, [id]))[0].n;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [id]);
      const one = Promise.resolve(first());
      await expect.poll(waiting, { interval: 10 }).toBe(1);
      const other = Promise.resolve(second());
      await expect.poll(waiting, { interval: 10 }).toBe(2);
      await holder.query("ROLLBACK");
      return await Promise.all([one, other]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }

  it.each(["decision first", "other first"])("leaves nothing open beside a request, a ring or a block: %s", async (order) => {
    const [gone, other] = await two();
    const [caller, callee] = await two();
    const friendshipId = await people.enabled(caller, callee);
    const race = async <T>(id: string, rival: () => PromiseLike<T>): Promise<T> => {
      const decide = () => suspend(services, "s1", id, RULES);
      if (order === "decision first") return (await inOrder(id, decide, rival))[1];
      return (await inOrder(id, rival, decide))[0];
    };
    await race(gone.accountId, () => people.send("POST", "/v1/friend-requests", other,
      { to: gone.accountId, introPromptId: "new_here" }));
    const [, asker] = await two();
    const [asked] = await two();
    await race(asked.accountId, () => askPractice(asker, asked));
    await race(callee.accountId, () => people.send("POST", "/v1/calls", caller, { friendshipId }));
    const [blocked, blocker] = await two();
    await race(blocked.accountId, () => people.block(blocker, blocked));
    for (const { accountId } of [gone, asked, callee, blocked]) {
      expect((await stored(accountId)).status).toBe("suspended");
      expect((await requests(accountId)).flat()).not.toContain("pending");
    }
    await expect.poll(async () => (await sql("SELECT 1 FROM calls WHERE callee = $1 AND state IN ('ringing','accepted')",
      [callee.accountId])).length, { timeout: 10_000 }).toBe(0);
  });

  it("lets one of two bans win", async () => {
    const [gone] = await two();
    const again = () => ban(services, "s1", gone.accountId, { reason: "rules" });
    expect(await inOrder(gone.accountId, again, again)).toEqual([{ answer: "done" }, { answer: "already" }]);
    expect(await lines(gone.accountId)).toEqual(["ban"]);
  });

  it("meets the living account of the line, also when the phone registers again at the same moment", async () => {
    // Decision first: the phone's registration is refused. Unused accounts, so a registration is one request.
    const stays = await people.person();
    const later = await people.closing(stays);
    const [, refused] = await inOrder(stays.accountId, () => suspend(services, "s1", stays.accountId, RULES), () => againOn503(later));
    expect(refused.statusCode).toBe(403);
    const gone = await people.person();
    const register = await people.closing(gone);
    const [made, decision] = await inOrder(gone.accountId, () => againOn503(register),
      () => suspend(services, "s1", gone.accountId, RULES));
    expect(made.statusCode).toBe(201);
    const successor = made.json<{ accountId: string }>().accountId;
    expect(decision).toEqual({ answer: "done", successor });
    expect([(await stored(gone.accountId)).status, (await stored(successor)).status]).toEqual(["closed", "suspended"]);
    expect([await lines(gone.accountId), await lines(successor)]).toEqual([[], ["suspend"]]);
    await sql(`UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL, suspended_until = NULL,
      status_reason = NULL WHERE id = $1`, [successor]);
    expect(await lift(services, "s1", gone.accountId)).toEqual({ answer: "no_living_account" });
  });

  it("has the running server close the socket and end the call, within seconds", async () => {
    const { callee: gone, id } = await people.friendCall("accepted");
    let closed = 0;
    const socket = await app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${gone.sessionToken}` } });
    socket.on("close", (code: number) => { closed = code; });
    expect(await suspend(services, "s1", gone.accountId, RULES)).toEqual({ answer: "done" });
    await expect.poll(() => closed, { timeout: 5_000 }).toBe(1008);
    await expect.poll(async () => (await sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state, { timeout: 10_000 })
      .toBe("ended");
  });

  it("keeps a report once, with its line", async () => {
    const [by, about] = await two();
    const id = newOpaqueId("rpt");
    await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [id, by.accountId, about.accountId]);
    expect([await preserve(services, "s1", id), await preserve(services, "s1", id), await preserve(services, "s1", newOpaqueId("rpt"))])
      .toEqual([{ answer: "done" }, { answer: "already" }, { answer: "not_found" }]);
    expect((await sql("SELECT preserved, retain_until >= preserved_at + interval '8760 hours' AS long FROM reports WHERE id = $1",
      [id]))[0]).toEqual({ preserved: true, long: true });
    expect(await sql("SELECT action FROM staff_log WHERE report_id = $1", [id])).toEqual([{ action: "preserve" }]);
  });
});
