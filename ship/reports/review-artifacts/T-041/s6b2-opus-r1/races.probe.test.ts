// Points 1 and 4: forced orders, then many people at once with everything that touches a request or a call.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { mustEndPasses } from "@src/calls/must-end.js";
import { expireRingingCalls } from "@src/calls/routes.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import type { Services } from "@src/services.js";
import { sweepTalkRequests } from "@src/talk/end.js";
import { againOn503 } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

import { act, ask, persons, server, sleep, statusOf, stored, type Server, type Suite } from "./kit.js";

describe("orders", () => {
  let suite: Suite;
  let on: Server;
  let deadlocks = 0;
  let events: Array<{ to: string; id: string; status: string }> = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "talk.request.updated") events.push(...accounts.map((to) => ({ to, id: body.request.id, status: body.request.status })));
      return send.call(this, accounts, body, ...rest);
    });
    suite = await isolatedDatabase();
    on = server(suite, "races");
    on.pool.on("connect", (client) => {
      (client as unknown as { connection: NodeJS.EventEmitter }).connection
        .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
    });
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  });
  beforeEach(() => { events = []; });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  const services = () => ({ pool: on.pool, delivery: new Delivery(undefined), config: suite.config }) as unknown as Services;
  const waiting = async () => (await suite.pool.query(`SELECT l.locktype FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE NOT l.granted AND a.application_name = 'probe_races' AND a.query NOT LIKE '%(0, 0)%' ORDER BY 1`)).rows.map((row) => row.locktype as string);
  async function until(count: number) {
    for (let i = 0; i < 300; i++) { if ((await waiting()).length >= count) return waiting(); await sleep(10); }
    throw new Error(`never ${count} waits: ${JSON.stringify(await waiting())}`);
  }
  async function hold(sql: string, args: unknown[]) {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query(sql, args);
    return async () => { await client.query("ROLLBACK"); client.release(); };
  }
  const row = "SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE";
  const told = (id: string) => events.filter((event) => event.id === id).map((event) => event.to).sort();

  it("two blocks the other way round, the first behind a held row", async () => {
    const [a, b] = await persons(suite, on, 2);
    const ids = [await stored(suite, a!, b!), await stored(suite, b!, a!, { held: true })];
    const release = await hold(row, [ids[0]]);
    const one = on.people.block(a!, b!).then((reply) => reply.statusCode);
    await until(1);
    const two = on.people.block(b!, a!).then((reply) => reply.statusCode);
    console.log("two blocks wait for", await until(2));
    await release();
    expect(await Promise.all([one, two])).toEqual([204, 204]);
    await sleep(50);
    expect(ids.map(told)).toEqual([[a!.accountId, b!.accountId].sort(), [b!.accountId]]);
  });

  it("a block that waits for a request holds up neither the loops nor other people, and the two sweeps pass it", async () => {
    const [a, b, c, d] = await persons(suite, on, 4);
    const { callId } = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId, { plannedEndAt: new Date(Date.now() - 1000) });
    const id = await stored(suite, a!, b!);
    const over = await stored(suite, c!, a!, { age: "2 minutes" });
    const release = await hold(row, [id]);
    const blocking = on.people.block(b!, a!).then((reply) => reply.statusCode);
    await until(1);
    const started = performance.now();
    await sweepTalkRequests(services());
    await expireRingingCalls(services());
    await mustEndPasses(services(), new AbortController().signal)();
    const loops = performance.now() - started;
    const ended = (await suite.pool.query("SELECT state FROM calls WHERE id = $1", [callId])).rows[0].state;
    const beside = await ask(on, a!, d!);
    const alone = await ask(on, c!, d!);
    console.log("while a block waits: loops", Math.round(loops), "ms, call", ended, "| A asks D", beside.statusCode, "| C asks D", alone.statusCode,
      "| run-out row of C", await statusOf(suite, over));
    await release();
    expect([await blocking, await statusOf(suite, over), alone.statusCode]).toEqual([204, "expired", 201]);
  });

  it("a closing that waits: the other person's block, their create, two closings of the two", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!);
    const release = await hold(row, [id]);
    const closeA = await on.people.closing(a!);
    const closeB = await on.people.closing(b!);
    const one = closeA().then((reply) => reply.statusCode);
    await until(1);
    const two = closeB().then((reply) => reply.statusCode);
    const block = on.people.block(b!, a!).then((reply) => reply.statusCode);
    await sleep(100);
    const free = await ask(on, b!, c!);
    await release();
    const done = await Promise.all([one, two, block]);
    console.log("closing A, closing B, B blocks A, B asks C meanwhile:", ...done, free.statusCode, await statusOf(suite, id), told(id).length);
    expect(done[0]).toBe(201);
    expect([201, 503]).toContain(done[1]);
    expect(await statusOf(suite, id)).toBe("withdrawn_closed");
    expect(told(id)).toEqual([b!.accountId]);
  });

  it("everything at once, 40 rounds", async () => {
    deadlocks = 0;
    const seen: Record<string, number> = {};
    for (let round = 0; round < 40; round++) {
      events = [];
      const p = await persons(suite, on, 6);
      const [a, b, c, d, e] = p as [typeof p[0], typeof p[0], typeof p[0], typeof p[0], typeof p[0]];
      if (round % 2) await seedPracticeCall(suite.pool, a.accountId, b.accountId);
      const age = round % 3 ? "1 second" : "2 minutes";
      const held = new Set<string>();
      const requests: Array<[string, string, string]> = [];
      for (const [from, to, hidden] of [[a, b, false], [b, a, true], [c, a, false], [d, a, true], [e, c, false]] as const) {
        const id = await stored(suite, from, to, { held: hidden, age });
        requests.push([id, from.accountId, to.accountId]);
        if (hidden) held.add(id);
      }
      const closing = await on.people.closing(round % 4 < 2 ? c : a);
      const gone = (round % 4 < 2 ? c : a).accountId;
      const count = async (name: string, work: PromiseLike<{ statusCode: number }>) => {
        await undefined;
        const reply = await work;
        const key = `${name} ${reply.statusCode}`;
        seen[key] = (seen[key] ?? 0) + 1;
        return reply.statusCode;
      };
      const later = (ms: number, work: () => PromiseLike<{ statusCode: number }>) => sleep(ms).then(work);
      const jobs = [
        () => count("block ba", on.people.block(b, a)), () => count("block ab", later(round % 5, () => on.people.block(a, b))),
        () => count("block ac", on.people.block(a, c)), () => count("closing", againOn503(closing)),
        () => count("cancel", act(on, a, requests[0]![0], "cancel")), () => count("decline", act(on, a, requests[2]![0], "decline")),
        () => count("create", ask(on, a, e)), () => count("create", ask(on, b, d)), () => count("create", ask(on, c, d)),
        async () => { await sweepTalkRequests(services()); return 200; }, async () => { await expireRingingCalls(services()); return 200; },
        async () => { await mustEndPasses(services(), new AbortController().signal)(); return 200; },
      ];
      // A different order each round.
      const order = jobs.map((job, i) => ({ job, key: (i * 7 + round * 5) % 12 })).sort((x, y) => x.key - y.key);
      const codes = await Promise.all(order.map(({ job }) => job()));
      expect(codes.filter((code) => code === 500)).toEqual([]);
      const open = await suite.pool.query(`SELECT id FROM talk_requests WHERE status = 'pending' AND ($1 IN (requester, recipient)
        OR (requester, recipient) IN (($2, $3), ($3, $2), ($2, $4), ($4, $2)))`, [gone, a.accountId, b.accountId, c.accountId]);
      expect(open.rows).toEqual([]);
      await sleep(20);
      for (const [id, from, to] of requests) {
        const now = await statusOf(suite, id);
        const people = told(id);
        expect(new Set(people).size, `${id} told twice`).toBe(people.length);
        if (held.has(id)) expect(people).not.toContain(to);
        if (now === "withdrawn_closed") expect(people).not.toContain(gone);
        if (now !== "pending") {
          for (const one of held.has(id) ? [from] : [from, to]) if (one !== gone) expect(people, `${now} round ${round}`).toContain(one);
        } else expect(people).toEqual([]);
      }
    }
    console.log("rounds:", JSON.stringify(seen), "deadlocks", deadlocks);
    expect(deadlocks).toBe(0);
  });
});
