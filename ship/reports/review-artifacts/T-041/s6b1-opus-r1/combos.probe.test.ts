// Reviewer's probe: every combination of the sweep with real rows; what the asker can see by when a request closes; a row
// that the contract cannot show; the time of a 404.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { Delivery, change } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/delivery.js";
import { PairLockScenario, type User } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/pair-lock-harness.js";
import { callPeople } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/test-db.js";
import { seedPracticeCall } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/test-practice-call.js";
import { endTalkRequest, sweepTalkRequests } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/talk/end.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let n = 0;
let events: Array<{ to: string; id: string; status: string }> = [];
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
}, 30_000);
afterAll(async () => { await suite?.close(); }, 20_000);
beforeEach(() => {
  s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++n}` });
  events = [];
  const send = Delivery.prototype.event;
  vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
    if (body.type === "talk.request.updated") events.push(...accounts.map((to) => ({ to, id: body.request.id, status: body.request.status })));
    return send.call(this, accounts, body, ...rest);
  });
});
afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

const people = async (count: number): Promise<User[]> => {
  const made = await s.users(count);
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)", made.map((u) => u.accountId));
  return made;
};
async function stored(from: string, to: string, held: boolean, ageS: number, kind = "practice") {
  const id = newOpaqueId("treq");
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, idempotency_key, created_at, expires_at)
    VALUES ($1, $7, $2, $3, 'en', 'practice_short', $4, $5, now() - $6 * interval '1 second', now() - $6 * interval '1 second' + interval '1 minute')`,
  id, from, to, held, randomUUID(), ageS, kind);
  return id;
}
const status = async (id: string) => (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0].status as string;
const sweep = () => sweepTalkRequests({ pool: s.role("sweep").pool, delivery: new Delivery(undefined) } as never);
const act = (who: User, id: string, action: string) => s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });

it("all combinations: held, whose call, in which role, which kind of call, before or after, time over", async () => {
  const wrong: string[] = [];
  const friends = callPeople(s.role("setup").app, suite.pool);
  const rows: Array<{ id: string; name: string; want: string }> = [];
  for (const held of [true, false]) for (const whose of ["nobody", "asker", "asked"]) for (const role of ["caller", "callee"])
    for (const kind of ["practice", "friend"]) for (const when of ["before", "after"]) for (const over of [false, true]) {
      if (whose === "nobody" && (role === "callee" || kind === "friend" || when === "after")) continue;
      s = s ?? s;
      let inCall: string | undefined; const created = new Date(Date.now() - (over ? 120_000 : 20_000));
      const at = new Date(created.getTime() + (when === "before" ? -5_000 : 5_000));
      const fresh = async () => {
        const id = newOpaqueId("acct");
        await run("INSERT INTO accounts (id, handle, declared_adult, terms_version, status, profile_set) VALUES ($1, $2, true, '2026-12-16', 'active', true)", id, `c${randomUUID().slice(0, 20).replaceAll("-", "")}`);
        return id;
      };
      if (whose !== "nobody") {
        const [x, y] = [await fresh(), await fresh()];
        if (kind === "practice") await seedPracticeCall(suite.pool, x, y, { createdAt: at, acceptedAt: at });
        else {
          const f = newOpaqueId("frnd");
          const [lo, hi] = [x, y].sort();
          await run("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now() - interval '3 days')", f, lo, hi);
          await run(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
            VALUES ($1, $2, $3, $4, 'accepted', $5::timestamptz - interval '3 seconds', $5::timestamptz + interval '50 seconds', $5)`, newOpaqueId("call"), f, x, y, at);
        }
        inCall = role === "caller" ? x : y;
      }
      const other = await fresh();
      const [a, b] = whose === "asker" ? [inCall!, other] : whose === "asked" ? [other, inCall!] : [other, await fresh()];
      const id = newOpaqueId("treq");
      await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, idempotency_key, created_at, expires_at)
        VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5, $6::timestamptz, $6::timestamptz + interval '1 minute')`, id, a, b, held, randomUUID(), created);
      const want = over ? "expired" : whose === "asker" || (whose === "asked" && (!held || when === "after")) ? "withdrawn_call" : "pending";
      rows.push({ id, want, name: [held ? "held" : "shown", whose, role, kind, when, over ? "over" : "open"].join(" ") });
    }
  void friends;
  await sweep();
  for (const row of rows) { const got = await status(row.id); if (got !== row.want) wrong.push(`${row.name}: ${got}, not ${row.want}`); }
  console.log(`combinations: ${rows.length}`);
  expect(wrong).toEqual([]);
  await expect.poll(() => rows.filter((r) => r.want !== "pending").every((r) => events.filter((e) => e.id === r.id).length === (r.name.startsWith("held") ? 1 : 2))).toBe(true);
  expect(rows.filter((r) => r.want === "pending" && events.some((e) => e.id === r.id))).toEqual([]);
});

it("through the routes: B in a call when asked: the held one outlives the call and closes with the next call, as a shown one", async () => {
  const [a, b, c, d] = await people(4);
  const first = await seedPracticeCall(suite.pool, c!.accountId, b!.accountId, { createdAt: new Date(Date.now() - 5000), acceptedAt: new Date(Date.now() - 5000) });
  const made = await s.send(s.role("ask"), "POST", "/v1/talk-requests", a!, { kind: "practice", language: "en", promptId: "practice_short", to: b!.accountId, idempotencyKey: randomUUID() });
  expect(made.statusCode).toBe(201);
  const id = made.json().id;
  await sweep();
  expect(await status(id)).toBe("pending");
  await run("UPDATE calls SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'hangup', accept_session_digest = NULL WHERE id = $1", first.callId);
  await sweep();
  expect(await status(id)).toBe("pending");
  const now = new Date(Date.now() + 5);
  await seedPracticeCall(suite.pool, d!.accountId, b!.accountId, { createdAt: now, acceptedAt: now });
  await sweep();
  expect(await status(id)).toBe("withdrawn_call");
  await expect.poll(() => events.filter((e) => e.id === id)).toEqual([{ to: a!.accountId, id, status: "closed" }]);
});

it("one row that the contract cannot show: do the others still end?", async () => {
  const [a, b, c, d] = await people(4);
  const poison = await stored(a!.accountId, b!.accountId, false, 120, "open");
  const good = await stored(c!.accountId, d!.accountId, false, 120);
  const outcome = await sweep().then(() => "ok", (error: Error) => `threw ${error.name}`);
  console.log("poison row:", outcome, "| open row:", await status(poison), "| other row:", await status(good));
  await run("UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE id = $1", poison);
  await sweep();
});

it("suspended or run-out sign-in while the action waits: 401 and nothing stored; a stranger waits for nobody", async () => {
  const [a, b, stranger] = await people(3);
  const id = await stored(a!.accountId, b!.accountId, false, 1);
  for (const [who, sql] of [[a!, "UPDATE accounts SET status = 'suspended' WHERE id = $1"], [b!, "UPDATE sessions SET expires_at = clock_timestamp() WHERE account_id = $1"]] as const) {
    const holder = await s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
    const role = s.role("wait");
    const acting = await s.park(role, () => s.send(role, "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action: who === a ? "cancel" : "decline" }));
    // Neither the stranger nor the wrong one of the two waits for the row.
    expect((await act(stranger!, id, "cancel")).statusCode).toBe(404);
    await run(sql, who.accountId);
    await holder.release();
    const reply = await acting.promise;
    expect([reply.statusCode, reply.json(), await status(id)]).toEqual([401, { error: "unauthorized" }, "pending"]);
  }
});

it("the time of a 404: held and unknown", async () => {
  const [a, b] = await people(2);
  const held = await stored(a!.accountId, b!.accountId, true, 1);
  const unknown = newOpaqueId("treq");
  const took: Record<string, number[]> = { held: [], unknown: [] };
  const services = { delivery: new Delivery(undefined) } as never;
  for (let i = 0; i < 800; i += 1) {
    for (const [name, id] of i % 2 ? [["held", held], ["unknown", unknown]] as const : [["unknown", unknown], ["held", held]] as const) {
      const from = performance.now();
      await change(suite.pool, (db, deliver) => endTalkRequest(db, deliver, services, { id, action: "decline", me: b!.accountId, tokenHash: "x" })).catch(() => undefined);
      took[name]!.push(performance.now() - from);
    }
  }
  const median = (list: number[]) => list.sort((x, y) => x - y)[list.length >> 1]!.toFixed(3);
  console.log(`404 median ms: held ${median(took.held!)}, unknown ${median(took.unknown!)}`);
});
