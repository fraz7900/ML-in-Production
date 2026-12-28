// Questions 3 and 4: real schedules on several connections. Who waits for whom comes from pg_blocking_pids and pg_locks.
import { readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { migrate } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { deleteExpiredReports } from "@src/safety/routes.js";
import { readReport } from "@src/staff/report.js";
import { closeReport, openReport } from "@src/staff/store.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const FILE = "043_report_call_facts.sql";
const UNDO = `DROP TRIGGER calls_keep_reported_facts ON calls; DROP FUNCTION keep_reported_call_facts; DROP INDEX reports_call_id;
  ALTER TABLE reports DROP COLUMN call_kind, DROP COLUMN call_at, DROP COLUMN call_answered, DROP COLUMN call_caller;
  DELETE FROM schema_migrations WHERE filename = '${FILE}'`;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let hand: Pool; // connections of this probe, without the server's limits
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  hand = new Pool({ connectionString: suite.config.DATABASE_URL, max: 6, options: undefined });
  app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { await app?.close(); await hand?.end(); await suite?.close(); vi.restoreAllMocks(); });

const note = (text: string) => process.stdout.write(`NOTE ${text}\n`);
const pidOf = async (db: PoolClient) => (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid as number;
const waitersOf = async (pid: number) => (await suite.pool.query(
  "SELECT pid, left(regexp_replace(query, '\\s+', ' ', 'g'), 90) AS query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rows as Array<{ pid: number; query: string }>;
const until = async (what: () => Promise<boolean>) => {
  for (let tries = 0; !await what(); tries++) {
    if (tries > 600) throw new Error("never reached");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
const waits = async (pid: number, n = 1) => { await until(async () => (await waitersOf(pid)).length >= n); return waitersOf(pid); };
const ask = (by: Person, about: Person, callId: string) =>
  people.send("POST", "/v1/reports", by, { targetAccountId: about.accountId, context: "call", category: "other", callId });
const report = async (by: Person, about: Person, callId: string) => {
  expect((await ask(by, about, callId)).statusCode).toBe(204);
  return idOf(callId, by);
};
const idOf = async (callId: string, by: Person) => (await suite.pool.query("SELECT id FROM reports WHERE call_id = $1 AND reporter = $2",
  [callId, by.accountId])).rows[0].id as string;
const seen = async (id: string) => {
  const answer = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
  return answer.answer === "shown" ? answer.view.call : answer.answer;
};
const over = async (): Promise<TestCall> => {
  const call = await people.friendCall("accepted");
  await people.action(call.caller, call.id, "end");
  await suite.pool.query("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
  return call;
};
const remove = "DELETE FROM calls WHERE id = $1";
const settle = <T>(work: Promise<T>) => work.then((value) => ({ ok: true as const, value }), (error: { code?: string }) => ({ ok: false as const, code: error.code }));
const locks = async (pid: number) => (await suite.pool.query<{ t: string; m: string; g: boolean }>(`SELECT relation::regclass::text AS t, mode AS m, granted AS g
  FROM pg_locks WHERE pid = $1 AND relation IN ('reports'::regclass, 'calls'::regclass, 'accounts'::regclass, 'call_refs'::regclass) ORDER BY 1, 2`, [pid])).rows
  .map((r) => `${r.t}:${r.m}${r.g ? "" : " (waits)"}`).join(", ");
const open = async () => { const db = await hand.connect(); await db.query("BEGIN"); return { db, pid: await pidOf(db) }; };
const end = async (...all: Array<{ db: PoolClient }>) => { for (const { db } of all) { await db.query("ROLLBACK").catch(() => undefined); db.release(); } };

describe("L1: the trigger and a report under way on the same call", () => {
  it("report first: its row is written and not committed, the deletion does not wait, the report keeps its own copy", async () => {
    const call = await over();
    const earlier = await report(call.caller, call.callee, call.id);
    const [holder, deleter] = [await open(), await open()];
    try {
      await holder.db.query("SELECT 1 FROM call_refs WHERE id = $1 FOR UPDATE", [call.id]);
      const sent = ask(call.callee, call.caller, call.id);
      const [waiting] = await waits(holder.pid);
      expect(await locks(waiting!.pid)).toContain("reports:RowExclusiveLock");
      const gone = settle(deleter.db.query(remove, [call.id]));
      expect(await Promise.race([gone, new Promise((resolve) => setTimeout(() => resolve("waits"), 3000))])).toMatchObject({ ok: true });
      expect(await waitersOf(deleter.pid)).toEqual([]);
      await deleter.db.query("COMMIT");
      await holder.db.query("COMMIT");
      expect((await sent).statusCode).toBe(204);
      expect(await seen(await idOf(call.id, call.callee))).toMatchObject({ kind: "friend", answered: true, by: "reported" });
      expect(await seen(earlier)).toMatchObject({ kind: "friend", answered: true, by: "reporter" });
    } finally { await end(holder, deleter); }
  });

  it("deletion first: the row is deleted and not committed, the report does not wait and keeps its own copy", async () => {
    const call = await over();
    const deleter = await open();
    try {
      await deleter.db.query(remove, [call.id]);
      const id = await report(call.callee, call.caller, call.id);
      expect(await waitersOf(deleter.pid)).toEqual([]);
      const live = await seen(id);
      await deleter.db.query("COMMIT");
      expect(await seen(id)).toEqual(live);
      expect(live).toMatchObject({ kind: "friend", answered: true, by: "reported" });
      expect((await ask(call.caller, call.callee, call.id)).statusCode).toBe(404);
    } finally { await end(deleter); }
  });
});

describe("L2: the trigger and the replacement of an account", () => {
  it("deletion first, with a live call and a report by the account: the replacement does not wait", async () => {
    const call = await people.friendCall("accepted");
    await report(call.caller, call.callee, call.id);
    const deleter = await open();
    try {
      await deleter.db.query("DELETE FROM call_participants WHERE call_id = $1", [call.id]);
      await deleter.db.query(remove, [call.id]);
      const again = await people.closing(call.caller);
      const reply = await again();
      expect(reply.statusCode).toBe(201);
      expect(await waitersOf(deleter.pid)).toEqual([]);
      await deleter.db.query("COMMIT");
      expect(await seen(await idOf(call.id, call.caller))).toMatchObject({ answered: true, by: "reporter" });
    } finally { await end(deleter); }
  });

  it("replacement first, stopped with the call's row in its hand: the deletion waits for it and there is no circle", async () => {
    const call = await people.friendCall("accepted");
    const id = await report(call.caller, call.callee, call.id);
    const [holder, deleter] = [await open(), await open()];
    try {
      const again = await people.closing(call.caller);
      await holder.db.query("LOCK TABLE room_cleanup IN SHARE ROW EXCLUSIVE MODE");
      const reply = again();
      const [replacing] = await waits(holder.pid);
      note(`L2 replacement stopped at: ${replacing!.query}; holds ${await locks(replacing!.pid)}`);
      const gone = settle(deleter.db.query(remove, [call.id]));
      const [waiting] = await waits(replacing!.pid);
      expect(waiting!.pid).toBe(deleter.pid);
      note(`L2 deletion waits for the replacement; holds ${await locks(deleter.pid)}`);
      await holder.db.query("COMMIT");
      expect((await reply).statusCode).toBe(201);
      const result = await gone;
      note(`L2 deletion after it: ${JSON.stringify(result.ok ? "deleted" : result.code)}`);
      expect(result.ok || result.code === "23503").toBe(true); // 23503: the clean-up of its room still names the call, as before 043
      expect(await seen(id)).toMatchObject({ answered: true, by: "reporter" });
    } finally { await end(holder, deleter); }
  });
});

describe("L3: the trigger and those who write reports", () => {
  it("staff have the report's row and then read the call while the deletion waits", async () => {
    const call = await over();
    const id = await report(call.callee, call.caller, call.id);
    const [staff, deleter] = [await open(), await open()];
    try {
      await openReport(staff.db, "s1", id);
      const gone = settle(deleter.db.query(remove, [call.id]));
      await waits(staff.pid);
      expect((await staff.db.query("SELECT c.id FROM reports r LEFT JOIN calls c ON c.id = r.call_id WHERE r.id = $1", [id])).rows).toEqual([{ id: call.id }]);
      expect(await closeReport(staff.db, "s1", id, "breach_action", "kept words")).toBe("closed");
      await staff.db.query("COMMIT");
      expect(await gone).toMatchObject({ ok: true });
      await deleter.db.query("COMMIT");
      expect((await suite.pool.query("SELECT outcome, note, closed_by, call_answered FROM reports WHERE id = $1", [id])).rows)
        .toEqual([{ outcome: "breach_action", note: "kept words", closed_by: "s1", call_answered: true }]);
    } finally { await end(staff, deleter); }
  });

  // pr.md, "Locks": "the trigger's write can wait for such a transaction, and never the other way round" (clean-up of old reports named).
  // "early": the circle closes at once and the clean-up is the victim. "late": the clean-up has waited longer than deadlock_timeout,
  // so the deletion is. "no trigger": the control, the same schedule without what 043 adds.
  it.each(["early", "late", "no trigger"] as const)("the clean-up of old reports and a deletion of two calls in one transaction (%s)", async (when) => {
    await deleteExpiredReports(suite.pool);
    if (when === "no trigger") await suite.pool.query("ALTER TABLE calls DISABLE TRIGGER calls_keep_reported_facts");
    const [first, second] = [await over(), await over()];
    const ids = [await report(first.callee, first.caller, first.id), await report(second.callee, second.caller, second.id)];
    await suite.pool.query("UPDATE reports SET retain_until = now() - interval '1 minute' WHERE id = ANY($1)", [ids]);
    // The one statement of the clean-up meets the reports in this order.
    const order = (await suite.pool.query("SELECT id, call_id FROM reports WHERE NOT preserved AND retain_until <= clock_timestamp()")).rows;
    expect(order).toHaveLength(2);
    const deleter = await open();
    try {
      await deleter.db.query(remove, [order[1].call_id]);
      const purge = settle(deleteExpiredReports(suite.pool));
      if (when === "no trigger") expect(await purge).toMatchObject({ ok: true, value: 2 });
      else note(`L3 ${when}: waits for the deletion: ${(await waits(deleter.pid))[0]!.query}`);
      if (when === "late") await new Promise((resolve) => setTimeout(resolve, 1500));
      const rest = await settle(deleter.db.query(remove, [order[0].call_id]));
      if (rest.ok) await deleter.db.query("COMMIT"); else await deleter.db.query("ROLLBACK");
      const cleaned = await purge;
      note(`L3 ${when}: deletion: ${rest.ok ? "done" : rest.code}; clean-up: ${cleaned.ok ? `${cleaned.value} reports` : cleaned.code}`);
      const circle = [rest.ok ? "" : rest.code, cleaned.ok ? "" : cleaned.code].filter(Boolean);
      expect(circle).toEqual([]);
    } finally {
      await end(deleter);
      await suite.pool.query("ALTER TABLE calls ENABLE TRIGGER calls_keep_reported_facts");
    }
  });

  it("the same with one call for each transaction: no circle", async () => {
    await deleteExpiredReports(suite.pool); // what the circle above left
    const [first, second] = [await over(), await over()];
    const ids = [await report(first.callee, first.caller, first.id), await report(second.callee, second.caller, second.id)];
    await suite.pool.query("UPDATE reports SET retain_until = now() - interval '1 minute' WHERE id = ANY($1)", [ids]);
    const order = (await suite.pool.query("SELECT id, call_id FROM reports WHERE NOT preserved AND retain_until <= clock_timestamp()")).rows;
    const deleter = await open();
    try {
      await deleter.db.query(remove, [order[1].call_id]);
      const purge = settle(deleteExpiredReports(suite.pool));
      await waits(deleter.pid);
      await deleter.db.query("COMMIT");
      expect(await purge).toMatchObject({ ok: true, value: order.length });
      expect(await settle(suite.pool.query(remove, [order[0].call_id]))).toMatchObject({ ok: true });
    } finally { await end(deleter); }
  });
});

describe("L4: the migration on a server that runs", () => {
  it("queues behind a replacement that has read reports, and the replacement then writes its call: no circle", async () => {
    const call = await people.friendCall("accepted");
    await suite.pool.query(UNDO);
    const holder = await open();
    const mover = createAppPool(suite.config.DATABASE_URL);
    try {
      const again = await people.closing(call.caller);
      // Stopped after usage() has read reports, before the call is touched.
      await holder.db.query("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [call.caller.accountId]);
      const reply = again();
      const [replacing] = await waits(holder.pid);
      note(`L4 replacement stopped at: ${replacing!.query}; holds ${await locks(replacing!.pid)}`);
      expect(await locks(replacing!.pid)).toContain("reports:AccessShareLock");
      const moving = settle(migrate(mover));
      const [migration] = await waits(replacing!.pid);
      note(`L4 migration waits: ${await locks(migration!.pid)}`);
      await holder.db.query("COMMIT");
      expect((await reply).statusCode).toBe(201);
      expect(await moving).toMatchObject({ ok: true });
      expect((await suite.pool.query("SELECT state FROM calls WHERE id = $1", [call.id])).rows).toEqual([{ state: "ended" }]);
    } finally { await end(holder); await mover.end(); }
  });

  it("waits for a writer of calls with reports in its hand: a report and a replacement wait behind it and then pass", async () => {
    const [call, other] = [await people.friendCall("accepted"), await people.friendCall("accepted")];
    await suite.pool.query(UNDO);
    const writer = await open();
    const mover = createAppPool(suite.config.DATABASE_URL);
    try {
      await writer.db.query("UPDATE calls SET room_retry_at = now() WHERE id = $1", [call.id]);
      const moving = settle(migrate(mover));
      const [migration] = await waits(writer.pid);
      note(`L4 migration waits for a writer of calls: ${await locks(migration!.pid)}`);
      const again = await people.closing(other.caller);
      const sent = ask(call.callee, call.caller, call.id);
      await waits(migration!.pid, 1);
      const reply = again();
      const behind = await waits(migration!.pid, 2);
      for (const one of behind) note(`L4 behind the migration: ${one.query}; holds ${await locks(one.pid)}`);
      await writer.db.query("SELECT * FROM calls WHERE id = $1 FOR UPDATE", [other.id]);
      await writer.db.query("COMMIT");
      expect(await moving).toMatchObject({ ok: true });
      expect((await sent).statusCode).toBe(204);
      expect((await reply).statusCode).toBe(201);
    } finally { await end(writer); await mover.end(); }
  });

  it("with 200,000 calls and reports: locks, rewriting and the index that the trigger uses", async () => {
    await suite.pool.query(UNDO);
    await hand.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id, status, closed_at)
      SELECT 'acct_fill' || i, 'fill_' || translate(i::text, '0123456789', 'abcdefghij'), '2026-12-16', true, gen_random_uuid(), 'active', NULL
      FROM generate_series(1, 400) i`);
    await hand.query(`INSERT INTO friendships (id, account_a, account_b, since)
      SELECT 'fshp_fill' || i, least(('acct_fill' || i) COLLATE "C", 'acct_fill' || (i + 200)), greatest(('acct_fill' || i) COLLATE "C", 'acct_fill' || (i + 200)), now()
      FROM generate_series(1, 200) i`);
    await hand.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      SELECT 'call_fill' || i, 'fshp_fill' || (i % 200 + 1), 'acct_fill' || (i % 200 + 1), 'acct_fill' || (i % 200 + 201),
        'ended', now(), now(), CASE WHEN i % 3 = 0 THEN now() END FROM generate_series(1, 200000) i`);
    await hand.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until, preserved, preserved_at)
      SELECT 'rpt_fill' || i, 'acct_fill' || (i % 200 + 1), 'acct_fill' || (i % 200 + 201), 'call', 'other', 'call_fill' || i, now(),
        now() + interval '9000 hours', i % 7 = 0, CASE WHEN i % 7 = 0 THEN now() END FROM generate_series(1, 200000) i`);
    const text = (await readFile(new URL(`../../projects/yaarian/services/backend/migrations/${FILE}`, import.meta.url), "utf8"))
      .split("\n").filter((line) => !line.startsWith("--")).join("\n");
    const run = await open();
    for (const statement of text.split(/;\n(?=\n*(?:CREATE|ALTER)\b)/).map((s) => s.trim()).filter(Boolean)) {
      const node = "SELECT pg_relation_filenode('reports') || '/' || pg_relation_filenode('calls') AS n";
      const before = (await run.db.query(node)).rows[0].n;
      const from = performance.now();
      await run.db.query(statement);
      const took = Math.round(performance.now() - from);
      note(`L4 ${statement.slice(0, 32).replaceAll("\n", " ")}: ${took} ms, rewritten ${before !== (await run.db.query(node)).rows[0].n}; ${await locks(run.pid)}`);
    }
    await end(run);
    const from = performance.now();
    await migrate(suite.pool);
    note(`L4 migrate() of 043: ${Math.round(performance.now() - from)} ms`);
    expect((await suite.pool.query("SELECT convalidated FROM pg_constraint WHERE conname = 'reports_call_facts_check' AND conrelid = 'reports'::regclass")).rows)
      .toEqual([{ convalidated: true }]);
    const plan = await suite.pool.query("EXPLAIN (FORMAT TEXT) UPDATE reports SET call_kind = 'friend' WHERE call_id = 'call_fill777' AND 'acct_x' IN (reporter, target)");
    note(`L4 plan: ${plan.rows.map((row) => row["QUERY PLAN"].trim()).join(" / ")}`);
    const deletion = await hand.query("EXPLAIN (ANALYZE, FORMAT TEXT) DELETE FROM calls WHERE id IN (SELECT 'call_fill' || i FROM generate_series(1, 500) i)");
    note(`L4 500 calls deleted: ${deletion.rows.map((row) => row["QUERY PLAN"].trim()).filter((line: string) => /Trigger|Execution/.test(line)).join(" / ")}`);
    expect((await suite.pool.query("SELECT count(*)::int AS n FROM reports WHERE call_caller IS NOT NULL")).rows[0].n).toBe(500);
  });
});
