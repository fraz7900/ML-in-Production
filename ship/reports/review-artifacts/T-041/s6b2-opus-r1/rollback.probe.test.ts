// Points 1 and 4: an end that is rolled back tells nobody and leaves the request; the 3-second loop beside a waiting block;
// a friend's ring beside a waiting closing.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { mustEndPasses } from "@src/calls/must-end.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import type { Services } from "@src/services.js";
import { againOn503 } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

import { persons, server, sleep, statusOf, stored, type Server, type Suite } from "./kit.js";

describe("rolled back, and beside the loops", () => {
  let suite: Suite;
  let on: Server;
  let events: string[] = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      events.push(...accounts.map((to) => `${to} ${body.type}`));
      return send.call(this, accounts, body, ...rest);
    });
    suite = await isolatedDatabase();
    on = server(suite, "rollback");
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  });
  beforeEach(() => { events = []; });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  async function holding(id: string) {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);
    return async () => { await client.query("ROLLBACK"); client.release(); };
  }
  const waits = async (count: number) => {
    for (let i = 0; i < 300; i++) {
      const { rowCount } = await suite.pool.query(`SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid)
        WHERE NOT l.granted AND a.application_name = 'probe_rollback' AND a.query NOT LIKE '%(0, 0)%'`);
      if (rowCount! >= count) return;
      await sleep(10);
    }
    throw new Error("never waited");
  };

  it("a block and a closing whose call cannot be ended: nothing stored, nobody told", async () => {
    await suite.pool.query(`CREATE FUNCTION probe_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'probe'; END $$`);
    await suite.pool.query("CREATE TRIGGER probe_refuse BEFORE UPDATE ON calls FOR EACH ROW EXECUTE FUNCTION probe_refuse()");
    try {
      const [a, b] = await persons(suite, on, 2);
      await seedPracticeCall(suite.pool, a!.accountId, b!.accountId);
      const id = await stored(suite, a!, b!);
      const block = await on.people.block(b!, a!);
      const closing = await againOn503(await on.people.closing(b!));
      await sleep(100);
      console.log("rolled back:", block.statusCode, closing.statusCode, await statusOf(suite, id), JSON.stringify(events));
      expect([block.statusCode, closing.statusCode, await statusOf(suite, id), events]).toEqual([500, 500, "pending", []]);
    } finally { await suite.pool.query("DROP TRIGGER probe_refuse ON calls"); }
  });

  it("the 3-second loop meets the call of a block that waits", async () => {
    const [a, b] = await persons(suite, on, 2);
    const { callId } = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId);
    const id = await stored(suite, a!, b!);
    await suite.pool.query("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", [a!.accountId]);
    const release = await holding(id);
    const blocking = on.people.block(b!, a!).then((reply) => reply.statusCode);
    await waits(1);
    const services = { pool: on.pool, delivery: new Delivery(undefined), config: suite.config } as unknown as Services;
    const started = performance.now();
    await mustEndPasses(services, new AbortController().signal)();
    const took = Math.round(performance.now() - started);
    await release();
    const code = await blocking;
    const call = (await suite.pool.query("SELECT state, end_kind FROM calls WHERE id = $1", [callId])).rows[0];
    console.log("loop beside a waiting block:", took, "ms", code, JSON.stringify(call));
    expect([code, call.state]).toEqual([204, "ended"]);
    expect(took).toBeLessThan(1_000);
  });

  it("a friend's ring to somebody whose closing waits", async () => {
    const [a, b, friend] = await persons(suite, on, 3);
    const friendshipId = await on.people.enabled(friend!, a!);
    const id = await stored(suite, b!, a!);
    const release = await holding(id);
    const close = await on.people.closing(a!);
    const closing = againOn503(close).then((reply) => reply.statusCode);
    await waits(1);
    const ring = on.people.send("POST", "/v1/calls", friend!, { friendshipId }).then((reply) => reply.statusCode);
    await waits(2);
    await release();
    const done = [await closing, await ring, await statusOf(suite, id)];
    const live = (await suite.pool.query("SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee)", [a!.accountId])).rowCount;
    console.log("ring beside a waiting closing:", ...done, "live calls", live);
    expect([done[0], done[2], live]).toEqual([201, "withdrawn_closed", 0]);
  });
});
