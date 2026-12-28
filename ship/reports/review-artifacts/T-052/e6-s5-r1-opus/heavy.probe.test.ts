// Fresh Opus, T-052 S5. H1: ONE call with as many reports as the limit of 10 a minute allows (no batch size helps there).
// G1: the missing test of F-T-052-1362: room work that arrives between the step's choice and its last DELETE.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { transact } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

async function pairOf(calls: number) {
  const [caller, callee] = [await people.person(), await people.person()];
  const id = await people.enabled(caller, callee);
  const { rows } = await suite.pool.query<{ id: string }>(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT 'call_' || md5($1 || i), $1, $2, $3, 'ended', now(), now() + interval '1 minute', now() FROM generate_series(1, $4::int) i RETURNING id`,
  [id, caller.accountId, callee.accountId, calls]);
  const ids = rows.map((row) => row.id).sort();
  await suite.pool.query(`INSERT INTO call_participants (call_id, account_id, identity)
    SELECT x, a, md5(x || a) FROM unnest($1::text[]) x CROSS JOIN unnest($2::text[]) a`, [ids, [caller.accountId, callee.accountId]]);
  return { id, caller, callee, ids };
}
async function over(id: string) {
  await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [id]);
  await suite.pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
}

it.each([28_800, 57_600, 150_000])("H1 one call with %i reports", async (count) => {
  const p = await pairOf(1);
  expect((await people.send("POST", "/v1/reports", p.callee,
    { callId: p.ids[0], targetAccountId: p.caller.accountId, context: "call", category: "other" })).statusCode).toBe(204);
  const { rows } = await suite.pool.query("SELECT to_jsonb(r) AS row FROM reports r WHERE call_id = $1", [p.ids[0]]);
  await transact(suite.pool, (db) => db.query(`INSERT INTO reports SELECT (jsonb_populate_record(NULL::reports, $1::jsonb ||
      jsonb_build_object('id', 'report_' || md5($2 || i)))).* FROM generate_series(2, $3::int) i`,
  [JSON.stringify(rows[0]!.row), p.ids[0], count]), { statementTimeoutMs: 100_000 });
  await suite.pool.query("ANALYZE reports");
  await over(p.id);
  const tries = [];
  for (let n = 0; n < 3; n++) {
    const began = performance.now();
    const answer = await eraseCallStep(suite.pool, p.id).catch((error: { code?: string }) => ({ status: `THROWN ${error.code ?? "no code"}`, deleted: 0 }));
    tries.push(`${answer.status} ${answer.deleted} ${Math.round(performance.now() - began)} ms`);
  }
  console.log(`NOTE H1 one call, ${count} reports: ${tries.join(" | ")}`);
  expect(tries.length).toBe(3);
});

it("G1 room work for one of two calls arrives after the choice: nothing goes, both calls keep their participants", async () => {
  const p = await pairOf(2);
  await over(p.id);
  const held = await people.whileHeld((db) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [p.ids[1]]),
    () => eraseCallStep(suite.pool, p.id),
    () => suite.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
      VALUES ('s5o-g1', 'participant_joined', 0, $1, 'RM_g1', 'ident', 'PA_g1', now() + interval '1 day')`, [p.ids[0]]));
  expect(held).toEqual({ status: "waits_for_room", deleted: 0 });
  expect((await suite.pool.query("SELECT 1 FROM calls WHERE id = ANY($1)", [p.ids])).rowCount).toBe(2);
  expect((await suite.pool.query("SELECT 1 FROM call_participants WHERE call_id = ANY($1)", [p.ids])).rowCount).toBe(4);
});
