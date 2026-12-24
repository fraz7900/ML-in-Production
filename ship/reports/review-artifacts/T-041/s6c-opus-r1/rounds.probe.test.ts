// Questions 1 and 4: rounds of everything at once around several yeses. No deadlock, no 500, one call per request and person.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { mustEndPasses } from "@src/calls/must-end.js";
import { expireRingingCalls, reconcileAcceptedCalls } from "@src/calls/routes.js";
import { RateLimiter } from "@src/limits.js";
import type { Services } from "@src/services.js";
import { sweepTalkRequests } from "@src/talk/end.js";
import { againOn503 } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { Delivery } from "@src/delivery.js";
import { idleMedia } from "@src/pair-lock-harness.js";

import { act, ask, persons, secondSession, server, sleep, stored, type Server, type Suite } from "./kit.js";

const ROUNDS = 40;

describe("rounds", () => {
  let suite: Suite;
  let on: Server;
  const lines: string[] = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    on = server(suite, "rounds", (line) => { lines.push(line); });
  });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  it(`${ROUNDS} rounds`, async () => {
    const services = { pool: on.pool, delivery: new Delivery(undefined), config: suite.config, media: { ...idleMedia, open: async () => "RM_test" },
      warnRoomCleanup: () => undefined } as unknown as Services;
    const seen: Record<string, number> = {};
    for (let round = 0; round < ROUNDS; round++) {
      const people = await persons(suite, on, 6);
      const [a, b, c, d, e, f] = people as [typeof people[0], typeof people[0], typeof people[0], typeof people[0], typeof people[0], typeof people[0]] as never as Array<NonNullable<typeof people[0]>>;
      const friendshipId = await on.people.enabled(f!, b!);
      const b2 = await secondSession(suite, b!);
      const age = round % 5 === 4 ? "59900 milliseconds" : "1 second";
      const ab = await stored(suite, a!, b!, { age });
      const ca = await stored(suite, c!, a!);
      const db_ = await stored(suite, d!, b!);
      const ed = await stored(suite, e!, d!);
      const ids = [ab, ca, db_, ed];
      const closing = round % 3 === 0 ? await on.people.closing(round % 2 ? a! : e!) : undefined;
      const count = async (name: string, work: () => PromiseLike<{ statusCode: number; body?: string }>) => {
        await sleep((round * 7 + name.length * 3) % 9);
        const reply = await work();
        const key = `${name} ${reply.statusCode}`;
        seen[key] = (seen[key] ?? 0) + 1;
        return { name, code: reply.statusCode, body: reply.body ?? "" };
      };
      const silent = (work: () => Promise<unknown>) => async () => { await work(); return { name: "loop", code: 200, body: "" }; };
      const jobs = [
        () => count("yes ab", () => act(on, b!, ab, "accept")), () => count("yes ab", () => act(on, b!, ab, "accept")),
        () => count("yes ab s2", () => act(on, b2, ab, "accept")), () => count("yes ca", () => act(on, a!, ca, "accept")),
        () => count("yes db", () => act(on, b!, db_, "accept")), () => count("yes ed", () => act(on, d!, ed, "accept")),
        () => count("ring fb", () => on.people.send("POST", "/v1/calls", f!, { friendshipId })),
        ...(round % 2 ? [() => count("cancel ab", () => act(on, a!, ab, "cancel"))] : []),
        ...(round % 4 === 1 ? [() => count("block", () => on.people.block(a!, b!))] : []),
        ...(round % 4 === 2 ? [() => count("block", () => on.people.block(b!, d!))] : []),
        ...(closing ? [() => count("closing", () => againOn503(closing))] : []),
        () => count("create", () => ask(on, b!, c!)), () => count("create", () => ask(on, f!, e!)),
        silent(() => sweepTalkRequests(services)), silent(() => expireRingingCalls(services)),
        silent(() => mustEndPasses(services, new AbortController().signal)()), silent(() => reconcileAcceptedCalls(services)),
      ];
      const order = jobs.map((job, i) => ({ job, key: (i * 7 + round * 5) % 17 })).sort((x, y) => x.key - y.key);
      const done = await Promise.all(order.map(({ job }) => job()));
      const failed = done.filter(({ code }) => code === 500);
      if (failed.length) console.log("FAILED round", round, JSON.stringify(failed), "\n", on.count.errors.join("\n "), "\n", lines.slice(-6).join(""));
      expect(failed).toEqual([]);
      on.count.errors.length = 0;
      await mustEndPasses(services, new AbortController().signal)();

      const { rows } = await suite.pool.query<{ id: string; status: string; calls: number }>(`SELECT r.id, r.status,
        (SELECT count(*)::int FROM calls c WHERE c.talk_request_id = r.id) AS calls FROM talk_requests r WHERE r.id = ANY($1)`, [ids]);
      for (const row of rows) expect(row.calls, `${row.status} round ${round}`).toBe(row.status === "accepted" ? 1 : 0);
      const busy = await suite.pool.query(`SELECT p.id FROM unnest($1::text[]) AS p(id) JOIN calls c ON p.id IN (c.caller, c.callee)
        AND c.state IN ('ringing','accepted') GROUP BY p.id HAVING count(*) > 1`, [people.map((one) => one.accountId)]);
      expect(busy.rows).toEqual([]);
      // No live practice call between two of whom one has blocked the other or is closed.
      const wrong = await suite.pool.query(`SELECT c.id FROM calls c WHERE c.state = 'accepted' AND c.kind = 'practice' AND (
        EXISTS (SELECT 1 FROM blocks WHERE (blocker = c.caller AND target = c.callee) OR (blocker = c.callee AND target = c.caller))
        OR EXISTS (SELECT 1 FROM accounts WHERE id IN (c.caller, c.callee) AND status <> 'active'))`);
      expect(wrong.rows).toEqual([]);
      const same = done.filter(({ name, code }) => name === "yes ab" && code === 200).map(({ body }) => (JSON.parse(body) as { id: string }).id);
      expect(new Set(same).size).toBeLessThanOrEqual(1);
      const made = (await suite.pool.query<{ accept_session_digest: string }>("SELECT id FROM calls WHERE talk_request_id = $1", [ab])).rows as unknown as Array<{ id: string }>;
      for (const id of same) expect(id).toBe(made[0]!.id);
      // Not both sessions of B get the call.
      const codes = [done.some(({ name, code }) => name === "yes ab" && code === 200), done.some(({ name, code }) => name === "yes ab s2" && code === 200)];
      expect(codes).not.toEqual([true, true]);
    }
    console.log("ROUNDS", JSON.stringify(seen), "deadlocks", on.count.deadlocks);
    expect(on.count.deadlocks).toBe(0);
  }, 240_000);
});
