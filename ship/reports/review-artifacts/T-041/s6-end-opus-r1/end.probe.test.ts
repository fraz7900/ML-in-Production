// Probes at d4d34c3b on the unchanged server: what a repeated yes leaves behind when its limit strikes, the daily number
// under many askers while the deletion runs, and the README's list against section 11 of the design.
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { Delivery } from "@src/delivery.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { RateLimiter } from "@src/limits.js";
import { buildApp, createAppPool } from "@src/app.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { deleteOldTalkRequests } from "@src/talk/retention.js";
import { randomUUID } from "node:crypto";

const README = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/README.md";

describe("README against design section 11", () => {
  const list = readFileSync(README, "utf8").split("\n").find((line) => line.startsWith("**Before they are switched on**"))!;
  it("REPRODUCTION names the legal and age work (row 20, D-276)", () => { expect(list).toMatch(/legal|age (work|signal)/i); });
  it("REPRODUCTION names the user's separate yes (row 21, D-276)", () => { expect(list).toMatch(/separate yes|user's yes|human/i); });
});

describe("limits", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: ReturnType<typeof createAppPool>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const events: string[] = [];
  const sql = (text: string, ...args: unknown[]) => suite.pool.query(text, args);
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      events.push(body.type);
      return send.call(this, accounts, body, ...rest);
    });
    suite = await isolatedDatabase();
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    pool = createAppPool(suite.config.DATABASE_URL, 10, "probe_end");
    app = buildApp({ config: suite.config, pool, redisPrefix: suite.redisPrefix,
      media: { ...idleMedia, open: async () => "RM_test" },
      push: { standard: async () => undefined, voip: async () => undefined } });
    people = callPeople(app, suite.pool);
  }, 90_000);
  afterAll(async () => { await app?.close(); await pool?.end(); await suite?.close(); vi.restoreAllMocks(); }, 30_000);

  async function persons(count: number): Promise<Person[]> {
    const made = [];
    for (let i = 0; i < count; i++) made.push(await people.person());
    await sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((one) => one.accountId));
    return made;
  }
  const ask = (from: Person, to: Person) => people.send("POST", "/v1/talk-requests", from, { kind: "practice", language: "en",
    promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const yes = (who: Person, requestId: string) =>
    people.send("POST", `/v1/talk-requests/${requestId}/actions`, who, { requestId, action: "accept" });

  it("a repeated yes past its limit changes and tells nothing, keeps no connection, and the next one gives the same call", async () => {
    const [a, b] = await persons(2);
    const requestId = (await ask(a!, b!)).json<{ id: string }>().id;
    const first = await yes(b!, requestId);
    const call = first.json<{ id: string }>().id;
    const state = async () => (await sql(`SELECT c.*, r.status FROM calls c JOIN talk_requests r ON r.id = c.talk_request_id
      WHERE c.id = $1`, call)).rows;
    const before = await state();
    const holder = await suite.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call]);
    events.length = 0;
    const from = performance.now();
    const refused = await yes(b!, requestId);
    const ms = Math.round(performance.now() - from);
    const told = [...events];
    await holder.query("ROLLBACK");
    holder.release();
    expect([first.statusCode, refused.statusCode, refused.json()]).toEqual([200, 503, { error: "internal" }]);
    expect(await state()).toEqual(before);
    expect(told).toEqual([]);
    expect([pool.waitingCount, pool.totalCount - pool.idleCount]).toEqual([0, 0]);
    const again = await yes(b!, requestId);
    expect([again.statusCode, again.json<{ id: string }>().id]).toEqual([200, call]);
    console.log(`PROBE repeat gave up after ${ms} ms`);
  });

  it("eight askers at once for the last two of the thirty places, while old requests are deleted: exactly two are shown", async () => {
    const shown: number[] = [];
    for (let round = 0; round < 5; round++) {
      const [b, c, ...askers] = await persons(10);
      await sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at,
        expires_at, closed_at) SELECT 'treq_' || replace(gen_random_uuid()::text, '-', ''), 'practice', $1, $2, 'en', 'practice_short',
        'declined', gen_random_uuid()::text, now() - n * interval '50 minutes', now() - n * interval '50 minutes' + interval '1 minute',
        now() - n * interval '50 minutes' FROM generate_series(1, 28) n`, c!.accountId, b!.accountId);
      const deleting = Promise.all([deleteOldTalkRequests(suite.pool, 24), deleteOldTalkRequests(suite.pool, 24)]);
      const replies = await Promise.all(askers.map((who) => ask(who, b!)));
      await deleting;
      expect(replies.map((reply) => reply.statusCode)).toEqual(askers.map(() => 201));
      expect(new Set(replies.map((reply) => Object.keys(reply.json<object>()).sort().join())).size).toBe(1);
      shown.push((await sql("SELECT 1 FROM talk_requests WHERE recipient = $1 AND NOT held AND status = 'pending'", b!.accountId)).rowCount!);
    }
    expect(shown).toEqual([2, 2, 2, 2, 2]);
  });
});
