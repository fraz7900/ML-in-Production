// REVIEW point 1: the real app with its own timers. A held attendance row of a practice call that ended in each possible way is
// skipped while it is held and closed by a later pass; held rows in front do not use up the limit; the call row is not locked.
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { closeUnknownAttendance } from "../../projects/yaarian/services/backend/src/rooms/attendance.js";
import { callPeople, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows as Array<Record<string, unknown>>;
beforeAll(async () => {
  suite = await isolatedDatabase();
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true });
  await app.ready();
  people = callPeople(app, suite.pool);
  await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
});
afterAll(async () => { await app.close(); await suite.close(); });

const attend = (call: TestCall, prefix: string, count: number) => sql(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at)
  SELECT $1, $2, 'RM_1', $3 || n, clock_timestamp() - interval '30 seconds' FROM generate_series(1, $4::int) n`, [call.id, call.caller.accountId, prefix, count]);
const open = async (call: TestCall) => (await sql("SELECT participant_sid FROM call_attendance WHERE call_id = $1 AND left_at IS NULL ORDER BY 1", [call.id]))
  .map((row) => row.participant_sid);
const end = async (call: TestCall) => (await sql("SELECT state, end_kind, ended_at FROM calls WHERE id = $1", [call.id]))[0]!;
async function held<T>(text: string, args: unknown[], run: () => Promise<T>): Promise<T> {
  const holder = await suite.pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query(text, args);
    return await run();
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
}

it.each([
  ["hang-up", async (c: TestCall) => { await people.action(c.callee, c.id, "end"); }],
  ["block", async (c: TestCall) => { await people.block(c.caller, c.callee); }],
  ["closing", async (c: TestCall) => { await (await people.closing(c.caller))(); }],
  ["restriction, by the loop", async (c: TestCall) => { await sql("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', NULL)", [c.callee.accountId]); }],
  ["planned end, by the pass", async (c: TestCall) => { await sql(`UPDATE calls SET created_at = clock_timestamp() - interval '31 minutes',
    accepted_at = clock_timestamp() - interval '31 minutes', planned_end_at = clock_timestamp() - interval '1 minute' WHERE id = $1`, [c.id]); }],
] as const)("ended by %s: held row left, closed later", { timeout: 60_000 }, async (name, finish) => {
  const call = await people.practiceCall();
  await attend(call, "PA_", 3);
  await finish(call);
  await expect.poll(async () => (await end(call)).state, { timeout: 15_000 }).toBe("ended");
  const { ended_at, end_kind } = await end(call);
  expect(ended_at).toBeInstanceOf(Date);
  await held("SELECT 1 FROM call_attendance WHERE call_id = $1 AND participant_sid = 'PA_2' FOR UPDATE", [call.id], async () => {
    await sql("UPDATE calls SET ended_at = ended_at - interval '2 minutes' WHERE id = $1", [call.id]);
    await expect.poll(() => open(call), { timeout: 10_000 }).toEqual(["PA_2"]);
    await new Promise((resolve) => setTimeout(resolve, 2_500)); // two more passes of the app
    expect(await open(call)).toEqual(["PA_2"]);
  });
  await expect.poll(() => open(call), { timeout: 10_000 }).toEqual([]);
  const sources = await sql("SELECT DISTINCT left_source FROM call_attendance WHERE call_id = $1", [call.id]);
  expect(sources).toEqual([{ left_source: "unknown" }]);
  process.stdout.write(`END ${name}: end_kind=${String(end_kind)}\n`);
});

it("a practice call cannot end without a time", async () => {
  const call = await people.practiceCall();
  await expect(sql("UPDATE calls SET state = 'ended', accept_session_digest = NULL WHERE id = $1", [call.id])).rejects.toMatchObject({ constraint: "calls_talk_end_check" });
});

it("more held rows than the limit do not keep a free one out; a held call row is not waited for", { timeout: 40_000 }, async () => {
  const [many, free] = [await people.practiceCall(), await people.practiceCall()];
  await attend(many, "PA_many", 250);
  await attend(free, "PA_free", 5);
  for (const call of [many, free]) await people.action(call.callee, call.id, "end");
  await held("SELECT 1 FROM call_attendance WHERE call_id = $1 FOR UPDATE", [many.id], async () => {
    await sql("UPDATE calls SET ended_at = ended_at - interval '2 minutes' WHERE id = ANY($1)", [[many.id, free.id]]);
    await held("SELECT 1 FROM calls WHERE id = ANY($1) FOR UPDATE", [[many.id, free.id]], async () => {
      const at = performance.now();
      await closeUnknownAttendance(suite.pool);
      process.stdout.write(`250 HELD: pass took ${Math.round(performance.now() - at)} ms\n`);
      expect(await open(free)).toEqual([]);
      expect(await open(many)).toHaveLength(250);
    });
  });
  await expect.poll(() => open(many), { timeout: 15_000 }).toEqual([]);
});
