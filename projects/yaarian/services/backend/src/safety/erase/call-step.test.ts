import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { lockPairKeys, transact } from "../../db.js";
import { Delivery } from "../../delivery.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { sweepPass } from "../../rooms/sweep.js";
import type { Services } from "../../services.js";
import { deleteExpiredReports } from "../routes.js";
import { suspend } from "../../staff/decide.js";
import { readReport } from "../../staff/report.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { seedPracticeCall } from "../../test-practice-call.js";
import { callEraseTables, callEraseWorkSql, eraseCallStep } from "./call-step.js";
import { eraseMap } from "./map.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  if (skipDbTests) return;
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); vi.restoreAllMocks(); } });

const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);
const line = (hours: number) => sql("UPDATE erase_line SET line = now() + $1 * interval '1 hour'", [hours]);
const removed = (id: string, hours: number) => sql("UPDATE friendships SET removed_at = now() - $2 * interval '1 hour' WHERE id = $1", [id, hours]);
const step = (id: string) => eraseCallStep(suite.pool, id);
const work = async (id: string) => (await sql(`SELECT ${callEraseWorkSql("f")} AS work FROM friendships f WHERE id = $1`, [id])).rows[0].work;
const snapshot = (ids: string[]) => Promise.all(["calls", "call_participants", "call_refs"].map(async (table) =>
  (await sql(`SELECT xmin::text, to_jsonb(t) AS row FROM ${table} t WHERE ${table === "call_participants" ? "call_id" : "id"}
    = ANY($1) ORDER BY 2`, [ids])).rows));

async function pair(a?: Person) {
  const caller = a ?? await people.person(), callee = await people.person();
  const id = await people.enabled(caller, callee);
  return { id, caller, callee };
}
type Pair = Awaited<ReturnType<typeof pair>>;
async function seed({ id, caller, callee }: Pair, state: string, count = 1): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newOpaqueId("call"));
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT x, $2, $3, $4, $5, now(), now() + interval '1 minute', CASE WHEN $5 IN ('accepted','ended') THEN now() END
    FROM unnest($1::text[]) x`, [ids, id, caller.accountId, callee.accountId, state]);
  await sql(`INSERT INTO call_participants (call_id, account_id, identity)
    SELECT x, a, md5(x || a) FROM unnest($1::text[]) x CROSS JOIN unnest($2::text[]) a`, [ids, [caller.accountId, callee.accountId]]);
  return ids;
}
const reportBody = (caller: Person, callId: string) => ({ targetAccountId: caller.accountId, callId, context: "call", category: "other" });

it.skipIf(skipDbTests)("takes 50 at a time, keeps the four staff facts and refs, and resumes from each commit", async () => {
  const p = await pair();
  const ids = (await Promise.all(["ended", "expired", "cancelled", "declined"].map((state) => seed(p, state, 30)))).flat();
  for (const id of [ids[0]!, ids.at(-1)!]) {
    expect((await people.send("POST", "/v1/reports", p.callee, reportBody(p.caller, id))).statusCode).toBe(204);
  }
  const reports = (await sql("SELECT id FROM reports WHERE call_id = ANY($1) ORDER BY id", [ids])).rows;
  const shown = async () => Promise.all(reports.map(async ({ id }) => {
    const result = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
    expect(result.answer).toBe("shown");
    return result.answer === "shown" && result.view.call;
  }));
  const facts = await shown(), refs = (await snapshot(ids))[2];
  expect(facts.every(Boolean)).toBe(true);
  expect(refs).toHaveLength(120);
  expect(await people.block(p.caller, p.callee)).toMatchObject({ statusCode: 204 });
  await removed(p.id, 49);
  await line(-48);
  const answers = async () => Promise.all([
    people.send("GET", "/v1/friendships", p.callee), people.send("GET", `/v1/calls/${ids[0]}`, p.callee),
    people.action(p.callee, ids[0]!, "end"), people.send("POST", `/v1/calls/${ids[0]}/token`, p.callee),
    people.send("POST", "/v1/calls", p.callee, { friendshipId: p.id }),
    people.send("POST", "/v1/reports", p.callee, reportBody(p.caller, ids[0]!)),
  ]).then((responses) => responses.map((reply) => [reply.statusCode, reply.body]));
  const before = await answers();
  expect(before.map(([status]) => status)).toEqual([200, 404, 404, 404, 404, 404]);
  for (const [deleted, left] of [[50, 70], [50, 20], [20, 0]] as const) {
    expect(await work(p.id)).toBe(true);
    expect(await step(p.id)).toEqual({ status: "deleted_batch", deleted });
    expect((await snapshot(ids)).map((rows) => rows.length)).toEqual([left, left * 2, 120]);
  }
  expect(await work(p.id)).toBe(false);
  expect(await step(p.id)).toEqual({ status: "nothing_left", deleted: 0 });
  expect(await snapshot(ids)).toEqual([[], [], refs]);
  expect(await shown()).toEqual(facts);
  expect(await answers()).toEqual(before);
  expect([...callEraseTables].sort()).toEqual(Object.keys(eraseMap).filter((table) => eraseMap[table]!.emptiedBy === "calls").sort());
});

it.skipIf(skipDbTests).each([[47, -48, false], [49, -48, true], [47, 24, false], [49, -50, false]] as const)(
  "uses both the line and DB clock (end %d hours ago, line offset %d)", async (age, offset, due) => {
    const p = await pair();
    const ids = await seed(p, "ended");
    await removed(p.id, age);
    await line(offset);
    expect((await step(p.id)).status).toBe(due ? "deleted_batch" : "not_due");
    expect((await snapshot(ids))[0]).toHaveLength(due ? 0 : 1);
  });

it.skipIf(skipDbTests)("keeps a suspended pair until a deletion and accepts deletion of both people", async () => {
  const remove = async (who: Person) => expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
  const p = await pair(), both = await pair();
  await seed(p, "ended");
  await seed(both, "ended");
  expect((await suspend({ pool: suite.pool, delivery: new Delivery(undefined) }, "s1", p.caller.accountId,
    { reason: "rules", until: new Date(Date.now() + 86_400_000) })).answer).toBe("done");
  await transact(suite.pool, async (db) => {
    await db.query("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
    await db.query("UPDATE accounts SET barred_at = now() - interval '49 hours' WHERE id = $1", [p.caller.accountId]);
    await db.query("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
  });
  await line(-48);
  expect((await step(p.id)).status).toBe("not_due");
  for (const who of [p.caller, both.caller, both.callee]) await remove(who);
  await sql("UPDATE accounts SET closed_at = now() - interval '49 hours' WHERE id = ANY($1) AND closed_at IS NOT NULL",
    [[both.caller.accountId, both.callee.accountId]]);
  await sql(`UPDATE account_erasures SET asked_at = asked_at - interval '49 hours', due_at = due_at - interval '49 hours',
    sign_in_kept_until = sign_in_kept_until - interval '49 hours' WHERE account_id = ANY($1)`,
  [[p.caller.accountId, both.caller.accountId, both.callee.accountId]]);
  for (const id of [p.id, both.id]) expect((await step(id)).status).toBe("deleted_batch");
});

it.skipIf(skipDbTests)("waits for live calls and every outstanding room row, then T3 closes a listed erased room", async () => {
  const p = await pair();
  const [live] = await seed(p, "accepted"), [clean, provision, inbox] = await seed(p, "ended", 3);
  await seed(p, "ended");
  const ids = [live!, clean!, provision!, inbox!];
  await sql("INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, now() + interval '1 day')", [clean]);
  await sql("INSERT INTO room_provisioning (call_id, kind, nonce, state) VALUES ($1, 'repair', 'nonce', 'released')", [provision]);
  await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
    VALUES ('s5-check', 'participant_joined', 0, $1, 'RM_s5', 'ident', 'PA_s5', now() + interval '1 day')`, [inbox]);
  await removed(p.id, 49);
  await line(-48);
  const before = await snapshot(ids);
  expect(await step(p.id)).toEqual({ status: "deleted_batch", deleted: 1 });
  expect(await step(p.id)).toEqual({ status: "waits_for_room", deleted: 0 });
  expect(await snapshot(ids)).toEqual(before);
  await sql("UPDATE calls SET state = 'ringing', accepted_at = NULL WHERE id = $1", [live]);
  expect((await step(p.id)).status).toBe("waits_for_room");
  await sql("UPDATE calls SET state = 'ended' WHERE id = $1", [live]);
  await sql("DELETE FROM room_cleanup WHERE call_id = $1", [clean]);
  await sql("DELETE FROM room_provisioning WHERE call_id = $1", [provision]);
  await sql(`UPDATE livekit_inbox SET state = 'done', room_name = NULL, room_sid = NULL, identity = NULL,
    participant_sid = NULL, completed_at = now() WHERE event_id = 's5-check'`);
  expect(await step(p.id)).toEqual({ status: "deleted_batch", deleted: 4 });
  const room = { name: inbox!, sid: "RM_s5", metadata: "" };
  let listed = [room];
  const close = vi.fn(async () => { listed = []; });
  await sweepPass({ pool: suite.pool, config: suite.config, media: { ...idleMedia, rooms: async () => listed, close },
    delivery: new Delivery(undefined), rate: {} as Services["rate"], warnRoomCleanup: () => undefined });
  expect(close).toHaveBeenCalledTimes(1);
  expect((await sql("SELECT 1 FROM livekit_inbox WHERE room_name = $1 AND state = 'pending'", [inbox])).rowCount).toBe(0);
  expect((await snapshot(ids)).map((rows) => rows.length)).toEqual([0, 0, 4]);
});

it.skipIf(skipDbTests).each([true, false])("keeps call facts through overlap with report purge (erase first: %s)", async (eraseFirst) => {
  const p = await pair(), ids = await seed(p, "ended", 2);
  for (const id of ids) expect((await people.send("POST", "/v1/reports", p.callee, reportBody(p.caller, id))).statusCode).toBe(204);
  await removed(p.id, 49);
  await line(-48);
  await sql("UPDATE reports SET retain_until = now() - interval '1 minute' WHERE call_id = ANY($1)", [ids]);
  const erase = () => step(p.id), purge = () => deleteExpiredReports(suite.pool);
  let second: Promise<number | Awaited<ReturnType<typeof step>>> | undefined;
  const first = await people.whileHeld<number | Awaited<ReturnType<typeof step>>>((db) =>
    db.query("SELECT 1 FROM reports WHERE call_id = ANY($1) FOR UPDATE", [ids]),
    () => eraseFirst ? erase() : purge(), async () => {
      second = eraseFirst ? purge() : erase();
      await expect.poll(async () => (await sql(`SELECT 1 FROM pg_stat_activity
        WHERE application_name = current_schema() AND cardinality(pg_blocking_pids(pid)) > 0`)).rowCount, { interval: 5 }).toBe(2);
    });
  expect(eraseFirst ? await second : first).toBe(2);
  expect(eraseFirst ? first : await second).toEqual({ status: "deleted_batch", deleted: 2 });
  expect((await snapshot(ids)).map((rows) => rows.length)).toEqual([0, 0, 2]);
});

it.skipIf(skipDbTests)("takes only this pair's friend calls, with the pair key, even when two steps run", async () => {
  const p = await pair(), other = await pair(p.caller);
  const ids = await seed(p, "ended"), kept = await seed(other, "ended");
  for (const kind of ["practice", "open"] as const) {
    kept.push((await seedPracticeCall(suite.pool, p.caller.accountId, p.callee.accountId,
      { kind, state: "ended", endedAt: new Date(), endKind: "hangup" })).callId);
  }
  await removed(p.id, 49);
  await line(-48);
  // Exercise the kind predicate independently of the schema's kind/friendship constraint.
  await sql("ALTER TABLE calls DROP CONSTRAINT calls_friendship_kind_check");
  await sql("UPDATE calls SET friendship_id = $1 WHERE id = ANY($2) AND kind <> 'friend'", [p.id, kept]);
  const before = await snapshot(kept);
  try {
    await transact(suite.pool, async (db) => {
      await lockPairKeys(db, [p.caller.accountId, p.callee.accountId], "shared");
      expect(await step(p.id)).toEqual({ status: "retry_later", deleted: 0 });
    });
    expect((await snapshot(ids))[1]).toHaveLength(2);
    expect((await Promise.all([step(p.id), step(p.id)])).map((r) => r.status).sort()).toEqual(["deleted_batch", "nothing_left"]);
    expect(await snapshot(kept)).toEqual(before);
  } finally {
    await sql("UPDATE calls SET friendship_id = NULL WHERE id = ANY($1) AND kind <> 'friend'", [kept]);
    await sql("ALTER TABLE calls ADD CONSTRAINT calls_friendship_kind_check CHECK ((kind = 'friend') = (friendship_id IS NOT NULL))");
  }
});

it.skipIf(skipDbTests).each(["40P01", "55P03", "23503", "line"])("handles %s after participant deletion atomically", async (fault) => {
  const p = await pair(), ids = await seed(p, "ended");
  await removed(p.id, 49);
  await line(-48);
  const before = await snapshot(ids);
  const action = fault === "line" ? "UPDATE erase_line SET line = now() - interval '50 hours'"
    : `IF nextval('s5_fault_once') = 1 THEN RAISE SQLSTATE '${fault}' USING CONSTRAINT = 'room_cleanup_call_id_fkey'; END IF`;
  await sql(`CREATE SEQUENCE s5_fault_once; CREATE FUNCTION s5_fault() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN ${action}; RETURN NULL; END $$; CREATE TRIGGER s5_fault AFTER DELETE ON call_participants
    FOR EACH STATEMENT EXECUTE FUNCTION s5_fault()`);
  try {
    const expected = fault === "line" ? "not_due" : fault === "23503" ? "waits_for_room" : "deleted_batch";
    expect((await step(p.id)).status).toBe(expected);
    if (expected !== "deleted_batch") expect(await snapshot(ids)).toEqual(before);
  } finally {
    await sql("DROP TRIGGER s5_fault ON call_participants; DROP FUNCTION s5_fault(); DROP SEQUENCE s5_fault_once");
  }
  expect((await step(p.id)).status).toBe(fault === "40P01" || fault === "55P03" ? "nothing_left" : "deleted_batch");
});

// Runs `act` with `body` at the start of every attempt's first DELETE; says how many attempts reached it.
async function attempts(body: string, act: () => Promise<unknown>) {
  await sql(`CREATE SEQUENCE s6c_tries; CREATE FUNCTION s6c_try() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM nextval('s6c_tries'); ${body} RETURN NULL; END $$;
    CREATE TRIGGER s6c_try BEFORE DELETE ON call_participants FOR EACH STATEMENT EXECUTE FUNCTION s6c_try()`);
  try {
    await act();
    return Number((await sql("SELECT last_value FROM s6c_tries")).rows[0].last_value);
  } finally {
    await sql("DROP TRIGGER s6c_try ON call_participants; DROP FUNCTION s6c_try(); DROP SEQUENCE s6c_tries");
  }
}

// F-T-052-1360: each report of a deleted call is written inside the step's one second. The sleep stands for many reports.
it.skipIf(skipDbTests)("takes one call when a batch of 50 does not fit in its time", async () => {
  const p = await pair(), ids = await seed(p, "ended", 50);
  await removed(p.id, 49);
  await line(-48);
  await sql(`CREATE FUNCTION s6c_slow() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.03); RETURN NULL; END $$;
    CREATE TRIGGER s6c_slow AFTER DELETE ON calls FOR EACH ROW EXECUTE FUNCTION s6c_slow()`);
  try {
    expect(await attempts("", () => expect(step(p.id)).resolves.toEqual({ status: "deleted_batch", deleted: 1 }))).toBe(2);
    expect((await snapshot(ids)).map((rows) => rows.length)).toEqual([49, 98, 50]);
  } finally {
    await sql("DROP TRIGGER s6c_slow ON calls; DROP FUNCTION s6c_slow()");
  }
});

it.skipIf(skipDbTests)("does not try a smaller batch after another error", async () => {
  const p = await pair(), ids = await seed(p, "ended", 2);
  await removed(p.id, 49);
  await line(-48);
  expect(await attempts("RAISE SQLSTATE '22012';", () => expect(step(p.id)).rejects.toMatchObject({ code: "22012" }))).toBe(1);
  expect((await snapshot(ids))[0]).toHaveLength(2);
});

// F-T-052-1603: a time-out is counted apart from the two lock failures: it neither uses one up nor gives them back.
it.skipIf(skipDbTests)("stops after a lock failure, a time-out and a second lock failure", async () => {
  const p = await pair(), ids = await seed(p, "ended", 2);
  await removed(p.id, 49);
  await line(-48);
  const body = `IF currval('s6c_tries') = 2 THEN RAISE SQLSTATE '57014'; END IF;
    IF currval('s6c_tries') < 4 THEN RAISE SQLSTATE '55P03'; END IF;`;
  expect(await attempts(body, () => expect(step(p.id)).resolves.toEqual({ status: "retry_later", deleted: 0 }))).toBe(3);
  expect((await snapshot(ids))[0]).toHaveLength(2);
});

// F-T-052-1680: the second try is a transaction of its own, and takes the pair's key as the first does.
it.skipIf(skipDbTests)("holds the pair's key in the second try too", async () => {
  const p = await pair();
  await seed(p, "ended", 2);
  await removed(p.id, 49);
  await line(-48);
  const body = `IF currval('s6c_tries') = 1 THEN RAISE SQLSTATE '57014'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_locks l, accounts a, accounts b WHERE a.id = '${p.caller.accountId}'
      AND b.id = '${p.callee.accountId}' AND l.pid = pg_backend_pid() AND l.locktype = 'advisory' AND l.mode = 'ExclusiveLock'
      AND (l.classid::int, l.objid::int) = (LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)))
    THEN RAISE SQLSTATE '22012'; END IF;`;
  expect(await attempts(body, () => expect(step(p.id)).resolves.toEqual({ status: "deleted_batch", deleted: 1 }))).toBe(2);
});

// F-T-052-1362: room work that arrives between the step's choice and its last DELETE. With one call the DELETE's room
// check keeps it; with two, the other one is deleted and only the count brings it back.
it.skipIf(skipDbTests).each([["the only call", 1], ["one of two calls", 2]])(
  "takes nothing when room work for %s arrives after the choice", async (_which, count) => {
    const p = await pair(), ids = (await seed(p, "ended", count)).sort();
    await removed(p.id, 49);
    await line(-48);
    const held = await people.whileHeld((db) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [ids.at(-1)]),
      () => step(p.id),
      () => sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
        VALUES ('s6c-' || $1, 'participant_joined', 0, $1, 'RM_s6c', 'ident', 'PA_s6c', now() + interval '1 day')`, [ids[0]]));
    expect(held).toEqual({ status: "waits_for_room", deleted: 0 });
    expect((await snapshot(ids)).map((rows) => rows.length)).toEqual([count, count * 2, count]);
  });

// The second is for a whole attempt: two statements of 0.6 s are each inside it, and together are not.
it.skipIf(skipDbTests)("gives an attempt one second in all, and throws what does not fit twice", async () => {
  const p = await pair(), ids = await seed(p, "ended", 2);
  await removed(p.id, 49);
  await line(-48);
  await sql(`CREATE FUNCTION s6c_slow() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.6); RETURN NULL; END $$;
    CREATE TRIGGER s6c_slow AFTER DELETE ON calls FOR EACH STATEMENT EXECUTE FUNCTION s6c_slow()`);
  try {
    expect(await attempts("PERFORM pg_sleep(0.6);", () => expect(step(p.id)).rejects.toMatchObject({ code: "57014" }))).toBe(2);
    expect((await snapshot(ids)).map((rows) => rows.length)).toEqual([2, 4, 2]);
  } finally {
    await sql("DROP TRIGGER s6c_slow ON calls; DROP FUNCTION s6c_slow()");
  }
});

it.skipIf(skipDbTests)("rechecks due before deleting any participant when the line changes during a lock wait", async () => {
  const p = await pair(), ids = await seed(p, "ended");
  await removed(p.id, 49);
  await line(-48);
  await sql(`CREATE FUNCTION s5_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'participant deletion reached'; END $$;
    CREATE TRIGGER s5_no_delete BEFORE DELETE ON call_participants FOR EACH ROW EXECUTE FUNCTION s5_no_delete()`);
  try {
    const held = await people.whileHeld((db) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", ids),
      () => step(p.id), () => line(-50));
    expect(held.status).toBe("not_due");
    expect((await snapshot(ids))[1]).toHaveLength(2);
  } finally {
    await sql("DROP TRIGGER s5_no_delete ON call_participants; DROP FUNCTION s5_no_delete()");
  }
});
