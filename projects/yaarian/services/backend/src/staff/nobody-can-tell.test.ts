// T-053 K2c: what a friend or the person in a call could still tell a suspension from a block by (F-T-053-236, 237, 239, 257).
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { lockPairKeys } from "../db.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { ban, lift, suspend, type DecisionServices } from "./decide.js";

describe.skipIf(skipDbTests)("nobody else can tell (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let pools: Record<"foreground" | "maintenance" | "delivery" | "preAuth", Pool>;
  let outside: Pool;
  let services: DecisionServices;
  const logs: string[] = [];
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    const pool = (max: number) => createAppPool(suite.config.DATABASE_URL, max);
    pools = { foreground: pool(10), maintenance: pool(3), delivery: pool(6), preAuth: pool(3) };
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pools, redisPrefix: suite.redisPrefix,
      media: idleMedia, maintenance: true, log: (line: string) => { logs.push(line); } });
    await app.ready();
    people = callPeople(app, suite.pool);
    outside = pool(2);
    services = { pool: outside, delivery: new Delivery(undefined) };
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    for (const one of [...Object.values(pools ?? {}), outside]) if (one && !one.ended) await one.end();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  async function two(): Promise<[Person, Person]> {
    const made: [Person, Person] = [await people.person(), await people.person()];
    await sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      [made.map((one) => one.accountId)]);
    return made;
  }
  async function listen(viewer: Person) {
    const heard: string[] = [];
    const state = { closed: false };
    const socket = await app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${viewer.sessionToken}` } });
    socket.on("message", (data: Buffer) => { heard.push((JSON.parse(data.toString()) as { type: string }).type); });
    socket.on("close", () => { state.closed = true; });
    return { heard, state, socket };
  }
  const warm = async (id: string) => (await sql("SELECT warmed_up_at IS NOT NULL AS warm FROM friendships WHERE id = $1", [id]))[0].warm;

  // Friends who have both written and are not yet warm: only the age of the friendship is missing.
  async function newFriends(): Promise<{ friend: Person; other: Person; id: string }> {
    const [friend, other] = await two();
    const request = await people.askFriend(friend, other);
    await people.send("POST", `/v1/friend-requests/${request.id}/actions`, other, { requestId: request.id, action: "accept" });
    const [row] = await sql("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
      [friend.accountId, other.accountId].sort());
    for (const one of [friend, other]) {
      const sent = await people.send("POST", `/v1/friendships/${row.id}/messages`, one, { friendshipId: row.id, text: "hello" });
      expect(sent.statusCode).toBeLessThan(300);
    }
    return { friend, other, id: row.id as string };
  }
  const dayOver = (id: string, hours: number) =>
    sql("UPDATE friendships SET since = clock_timestamp() - $2 * interval '1 hour' WHERE id = $1", [id, hours]);

  it.each(["suspend", "ban"])("warms no friendship of a barred person, until the lift: %s", async (way) => {
    const barred = await newFriends();
    const control = await newFriends();
    const ears = [await listen(barred.friend), await listen(control.friend)];
    await delay(300);
    for (const ear of ears) ear.heard.length = 0;
    const answer = await (way === "ban" ? ban(services, "s1", barred.other.accountId, { reason: "rules" })
      : suspend(services, "s1", barred.other.accountId, RULES));
    expect(answer.answer).toBe("done");
    // The barred pair is older, so the pass meets it first: when the other pair is warm, the pass has been past it.
    await dayOver(barred.id, 26);
    await dayOver(control.id, 25);
    await expect.poll(() => ears[1]!.heard, { timeout: 8_000 }).toContain("consent.updated");
    expect([await warm(barred.id), ears[0]!.heard]).toEqual([false, []]);
    expect(await lift(services, "s1", barred.other.accountId)).toEqual({ answer: "done" });
    await expect.poll(() => ears[0]!.heard, { timeout: 8_000 }).toContain("consent.updated");
    expect(await warm(barred.id)).toBe(true);
    for (const ear of ears) ear.socket.terminate();
  });

  // The pass has listed the pair and waits for the account's key; the bar is committed while it waits.
  it("looks at both accounts again under the keys", async () => {
    const pair = await newFriends();
    const control = await newFriends();
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [pair.other.accountId]);
      await dayOver(pair.id, 26);
      await expect.poll(async () => (await sql(`SELECT 1 FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::int
        WHERE a.id = $1 AND l.locktype = 'advisory' AND l.classid = 0 AND NOT l.granted`, [pair.other.accountId])).length,
      { interval: 10, timeout: 8_000 }).toBe(1);
      await holder.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [pair.other.accountId]);
      await holder.query("COMMIT");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await dayOver(control.id, 25);
    await expect.poll(() => warm(control.id), { timeout: 8_000 }).toBe(true);
    expect(await warm(pair.id)).toBe(false);
  });

  const state = async (id: string) => (await sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state as string;

  // The ordinary pass comes every 3 s. Three calls in turn, each decided just after the one before has ended.
  it("has the call ended as soon as the server hears of the decision", async () => {
    const took: number[] = [];
    for (const kind of ["accepted", "ringing", "accepted"] as const) {
      const { caller, callee, id } = await people.friendCall(kind);
      const ear = await listen(caller);
      await delay(200);
      const began = Date.now();
      expect(await suspend(services, "s1", callee.accountId, RULES)).toEqual({ answer: "done" });
      await expect.poll(() => state(id), { timeout: 8_000, interval: 10 }).not.toBe(kind);
      took.push(Date.now() - began);
      ear.socket.terminate();
    }
    expect(Math.max(...took)).toBeLessThan(1_000);
  });

  it("ends a ring in its last half second as after a block, not as one that ran out", async () => {
    for (let n = 0; n < 3; n++) {
      const { caller, callee, id } = await people.friendCall("ringing");
      const ear = await listen(caller);
      await delay(200);
      ear.heard.length = 0;
      await sql("UPDATE calls SET ring_expires_at = clock_timestamp() + interval '500 milliseconds' WHERE id = $1", [id]);
      await suspend(services, "s1", callee.accountId, RULES);
      await expect.poll(() => ear.heard.filter((type) => type.startsWith("call.")), { timeout: 8_000 }).toEqual(["call.declined"]); // as after a block by the person asked
      ear.socket.terminate();
    }
  });

  it("tells the other once a busy maintenance pool is free again, and signs out meanwhile", async () => {
    const [gone, other] = await two();
    await people.askFriend(gone, other);
    const ear = await listen(other);
    const [leaver] = await two();
    const leaving = await listen(leaver);
    await delay(200);
    ear.heard.length = 0;
    const held = await Promise.all([0, 1, 2].map(() => pools.maintenance.connect()));
    try {
      await suspend(services, "s1", gone.accountId, RULES);
      await delay(100);
      const began = Date.now();
      await people.send("DELETE", "/v1/session", leaver);
      await expect.poll(() => leaving.state.closed, { interval: 10 }).toBe(true);
      expect(Date.now() - began).toBeLessThan(1_000);
      await delay(3_200); // longer than one wait for a connection
    } finally {
      for (const one of held) one.release();
    }
    await expect.poll(() => ear.heard, { timeout: 8_000 }).toEqual(["friend.request.updated"]);
    ear.socket.terminate();
  });

  it("ends a stored request that the contract does not know, and tells the others of theirs", async () => {
    const [gone, odd] = await two();
    const [other] = await two();
    await people.askFriend(odd, gone);
    await people.askFriend(other, gone);
    await sql("UPDATE friend_requests SET intro_prompt_id = 'retired_prompt' WHERE sender = $1", [odd.accountId]);
    const ear = await listen(other);
    await delay(200);
    ear.heard.length = 0;
    expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "done" });
    expect(await sql("SELECT DISTINCT status FROM friend_requests WHERE recipient = $1", [gone.accountId]))
      .toEqual([{ status: "declined" }]);
    await expect.poll(() => ear.heard, { timeout: 8_000 }).toEqual(["friend.request.updated"]);
    // F-T-053-288, 289: the row that was not told is logged, under a word for friend requests.
    expect(logs.join("")).toContain("friend_event_failed");
    expect(logs.join("")).not.toContain("talk_event_failed");
    ear.socket.terminate();
  });

  // F-T-053-289: the pass does not even take the keys of a barred pair. With the list unfiltered it would wait for this one.
  it("does not list the friendship of a barred person, so it takes no key for it", async () => {
    const barred = await newFriends();
    const control = await newFriends();
    expect(await ban(services, "s1", barred.other.accountId, { reason: "rules" })).toEqual({ answer: "done" });
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await lockPairKeys(holder, [barred.friend.accountId, barred.other.accountId], "exclusive");
      await dayOver(barred.id, 26);
      await dayOver(control.id, 25);
      await expect.poll(() => warm(control.id), { timeout: 8_000 }).toBe(true);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });
});
