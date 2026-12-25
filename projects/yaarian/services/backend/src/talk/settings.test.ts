// T-041 S6e1 (design section 11): my own switch "practice requests". That the asker cannot tell it from no answer is in
// facts.test.ts and reads.test.ts, and that a create reads it after its waits in routes.test.ts.
import { randomUUID } from "node:crypto";

import { TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { idleMedia, PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { ownState } from "./reads.js";
import { DELETE_SQL } from "./retention.js";

describe.skipIf(skipDbTests)("my switch for practice requests (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let scenarios = 0;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }, {},
    { ...idleMedia, open: async () => "RM_test" }); });
  afterEach(async () => { await s.finish(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  const read = (who?: User) => s.send(s.role("read"), "GET", "/v1/me/practice", who);
  const put = (who: User | undefined, payload: object, role: Role = s.role("put")) =>
    s.send(role, "PUT", "/v1/me/practice", who, payload);
  const ask = (from: User, to: User) => s.send(s.role("ask"), "POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const act = (who: User, id: string, action: string) =>
    s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action }, { "call-view": "2" });
  const stored = async (who: User) =>
    (await run("SELECT practice_requests AS on FROM accounts WHERE id = $1", who.accountId)).rows[0]!.on as boolean;

  it("is on for a new account, and the last write wins, for me only", async () => {
    const [a, b] = await people(2);
    expect((await read(a)).json()).toEqual({ state: "ready", requestsOn: true });
    for (const requestsOn of [false, false, true, false]) {
      const reply = await put(a, { requestsOn });
      expect([reply.statusCode, reply.headers["cache-control"], reply.json()])
        .toEqual([200, "private, no-store", { state: "ready", requestsOn }]);
      expect((await read(a)).json()).toEqual({ state: "ready", requestsOn });
    }
    expect([await stored(a!), await stored(b!)]).toEqual([false, true]);
  });

  it("is on again for an account that replaces another on the same phone", async () => {
    const installId = randomUUID();
    const register = async (handle: string) => (await s.send(s.role("read"), "POST", "/v1/accounts", undefined,
      { installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true })).json<User>();
    const old = await register("phone_first");
    await put(old, { requestsOn: false });
    const replacing = await register("phone_second");
    expect([await stored(old), (await read(replacing)).json()]).toMatchObject([false, { requestsOn: true }]);
    expect((await read(old)).statusCode).toBe(401);
  });

  it("can be changed while practice calls are not open to me, and the state says so", async () => {
    const [a, b] = await people(2);
    await run("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", a!.accountId);
    await run("UPDATE accounts SET email_confirmed_at = NULL WHERE id = $1", b!.accountId);
    expect((await put(a, { requestsOn: false })).json()).toEqual({ state: "practice_off", requestsOn: false });
    expect((await put(b, { requestsOn: false })).json()).toEqual({ state: "email_not_confirmed", requestsOn: false });
  });

  it("takes exactly the one field, and only from somebody who is signed in and active", async () => {
    const [a, b] = await people(2);
    for (const payload of [{}, { requestsOn: "false" }, { requestsOn: null }, { requestsOn: false, extra: 1 }]) {
      const reply = await put(a, payload);
      expect([reply.statusCode, reply.headers["cache-control"]], JSON.stringify(payload)).toEqual([400, "private, no-store"]);
    }
    await run("UPDATE accounts SET status = 'suspended' WHERE id = $1", b!.accountId);
    const refused = [await put(undefined, { requestsOn: false }), await put(b, { requestsOn: false })];
    expect(refused.map((reply) => [reply.statusCode, reply.headers["cache-control"]]))
      .toEqual([[401, "private, no-store"], [403, "private, no-store"]]);
    expect([await stored(a!), await stored(b!)]).toEqual([true, true]);
  });

  it("writes and reads nothing for an account that was suspended after the sign-in was checked", async () => {
    const [a] = await people(1);
    // Somebody is just taking the account away; the write waits for the row and then reads the status again.
    const other = await suite.pool.connect();
    await other.query("BEGIN");
    await other.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [a!.accountId]);
    const role = s.role("put");
    const putting = await s.park(role, () => put(a, { requestsOn: false }, role));
    await other.query("COMMIT");
    other.release();
    expect((await putting.promise).statusCode).toBe(403);
    expect(await stored(a!)).toBe(true);
    await expect(ownState(suite.pool, a!.accountId)).rejects.toMatchObject({ status: 401 });
  });

  it("allows thirty changes a minute, apart from the limit of the actions", async () => {
    const [a] = await people(1);
    const statuses = [];
    for (let i = 0; i < 31; i += 1) statuses.push((await put(a, { requestsOn: false })).statusCode);
    expect(statuses).toEqual([...Array<number>(30).fill(200), 429]);
    expect((await act(a!, `treq_${"a".repeat(22)}`, "cancel")).statusCode).toBe(404);
  });

  it("off holds a friend's request too, and the friend's call still rings", async () => {
    const [a, b] = await people(2);
    const friendshipId = await s.callEnabled(a!, b!);
    await put(b, { requestsOn: false });
    const id = TalkRequest.parse((await ask(a!, b!)).json()).id;
    expect((await run("SELECT held FROM talk_requests WHERE id = $1", id)).rows[0]!.held).toBe(true);
    expect((await s.send(s.role("read"), "GET", `/v1/talk-requests/${id}`, b)).statusCode).toBe(404);
    await act(a!, id, "cancel");
    expect((await s.send(s.role("act"), "POST", "/v1/calls", a, { friendshipId })).statusCode).toBe(201);
  });

  it("leaves a request that was already shown open, and it can still be answered with a yes", async () => {
    const [a, b] = await people(2);
    const id = TalkRequest.parse((await ask(a!, b!)).json()).id;
    await put(b, { requestsOn: false });
    expect((await s.send(s.role("read"), "GET", `/v1/talk-requests/${id}`, b)).json()).toMatchObject({ status: "pending" });
    expect((await act(b!, id, "accept")).statusCode).toBe(200);
  });

  it("has an index that the deletion of old requests can use", async () => {
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN; SET LOCAL enable_seqscan = off");
      const plan = await client.query(`EXPLAIN ${DELETE_SQL}`.replace("$1", "24").replace("$2", "100"));
      expect(JSON.stringify(plan.rows)).toContain("ended_talk_requests");
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
