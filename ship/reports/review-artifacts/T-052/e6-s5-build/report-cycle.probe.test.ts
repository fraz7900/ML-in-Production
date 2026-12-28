import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { deleteExpiredReports } from "@src/safety/routes.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

it("retries the L3 reverse report-order cycle against real PostgreSQL locks", async () => {
  const { pool } = suite;
  const people = callPeople(app, pool);
  const call = await people.friendCall("ringing");
  const pair = call.friendshipId!;
  const first = call.id;
  expect((await people.action(call.callee, first, "decline")).statusCode).toBe(200);
  const second = (await people.send("POST", "/v1/calls", call.caller, { friendshipId: pair })).json<{ id: string }>().id;
  expect((await people.action(call.callee, second, "decline")).statusCode).toBe(200);
  for (const id of [first, second]) {
    expect((await people.send("POST", "/v1/reports", call.callee, {
      callId: id, targetAccountId: call.caller.accountId, context: "call", category: "other",
    })).statusCode).toBe(204);
  }
  const reports = (await pool.query<{ id: string }>(`UPDATE reports SET retain_until = now() - interval '1 minute' RETURNING id`)).rows;
  expect(reports).toHaveLength(2);
  await pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [pair]);
  await pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
  // PostgreSQL fires same-kind triggers in name order. S2a has written the first report before this one pauses.
  await pool.query(`CREATE SEQUENCE s5_gate_seq; CREATE FUNCTION s5_gate() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF nextval('s5_gate_seq') = 1 THEN PERFORM pg_advisory_xact_lock(105052, 500); END IF; RETURN OLD; END $$;
    CREATE TRIGGER z_s5_gate BEFORE DELETE ON calls FOR EACH ROW EXECUTE FUNCTION s5_gate()`);
  const gate = await pool.connect(), cleaner = await pool.connect();
  const waitOn = (pid: number) => expect.poll(async () => (await pool.query(`SELECT 1 FROM pg_stat_activity
    WHERE application_name = current_schema() AND $1 = ANY(pg_blocking_pids(pid))`, [pid])).rowCount, { interval: 5 }).toBe(1);
  let erase: ReturnType<typeof eraseCallStep> | undefined, purge: Promise<number> | undefined;
  try {
    await gate.query("BEGIN");
    await gate.query("SELECT pg_advisory_xact_lock(105052, 500)");
    const gatePid = (await gate.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    erase = eraseCallStep(pool, pair);
    await waitOn(gatePid);
    const eraserPid = (await pool.query<{ pid: number }>("SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [gatePid])).rows[0]!.pid;
    // Locate the second report (whichever tuple the call DELETE visits second), then hold it as the cleaner.
    const other = await pool.query("SELECT id FROM reports FOR UPDATE SKIP LOCKED");
    expect(other.rowCount).toBe(1);
    await cleaner.query("BEGIN");
    await cleaner.query("DELETE FROM reports WHERE id = $1", [other.rows[0].id]);
    purge = deleteExpiredReports(cleaner as unknown as typeof pool).then(async (count) => {
      await cleaner.query("COMMIT");
      return count;
    });
    await waitOn(eraserPid);
    await gate.query("COMMIT");
    expect(await purge).toBe(1);
    expect(await erase).toEqual({ status: "deleted_batch", deleted: 2 });
    // The aborted pass got through the gate on one call. The successful retry adds two.
    expect((await pool.query("SELECT last_value::int FROM s5_gate_seq")).rows[0].last_value).toBe(3);
  } finally {
    await gate.query("ROLLBACK");
    await Promise.allSettled([erase, purge]);
    await cleaner.query("ROLLBACK");
    gate.release(); cleaner.release();
  }
}, 15_000);
