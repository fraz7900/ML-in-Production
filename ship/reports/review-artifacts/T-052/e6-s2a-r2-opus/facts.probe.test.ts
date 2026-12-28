// Questions 1, 2, 5 and 6: what staff see at every step, and what the trigger writes, through the real routes.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { preserveReport } from "@src/safety/routes.js";
import { readReport } from "@src/staff/report.js";
import { closeReport, openReport } from "@src/staff/store.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let pool: ReturnType<typeof createAppPool>;
let people: ReturnType<typeof callPeople>;
const lines: string[] = [];
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  const url = new URL(suite.config.DATABASE_URL);
  url.searchParams.set("options", `${url.searchParams.get("options")} -c TimeZone=America/St_Johns`);
  pool = createAppPool(url.href);
  app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool, redisPrefix: suite.redisPrefix, media: idleMedia,
    log: (line: string) => { lines.push(line); } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { await app?.close(); await pool?.end(); await suite?.close(); vi.restoreAllMocks(); });

const report = async (by: Person, about: Person, callId: string) => {
  const reply = await people.send("POST", "/v1/reports", by, { targetAccountId: about.accountId, context: "call", category: "harassment", callId });
  expect({ status: reply.statusCode, body: reply.body }).toEqual({ status: 204, body: "" });
  return (await suite.pool.query<{ id: string }>("SELECT id FROM reports WHERE call_id = $1 AND reporter = $2 ORDER BY created_at DESC LIMIT 1",
    [callId, by.accountId])).rows[0]!.id;
};
const seen = async (id: string) => {
  const answer = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
  return answer.answer === "shown" ? answer.view.call : answer.answer;
};
// The truth, written here from the call's row: text keeps the microseconds.
const truth = async (callId: string) => (await suite.pool.query(`SELECT kind, COALESCE(accepted_at, created_at) AS at,
  (COALESCE(accepted_at, created_at) AT TIME ZONE 'UTC')::text AS exact, accepted_at IS NOT NULL AS answered, caller FROM calls WHERE id = $1`, [callId])).rows[0];
const view = (t: Awaited<ReturnType<typeof truth>>, by: Person) =>
  ({ kind: t.kind, at: t.at, answered: t.answered, by: t.caller === by.accountId ? "reporter" : "reported" });
const copy = async (id: string) => (await suite.pool.query(`SELECT call_kind AS kind, (call_at AT TIME ZONE 'UTC')::text AS exact,
  call_answered AS answered, call_caller AS caller FROM reports WHERE id = $1`, [id])).rows[0];
const rest = async (id: string) => (await suite.pool.query(`SELECT to_jsonb(r) - ARRAY['call_kind','call_at','call_answered','call_caller'] AS row
  FROM reports r WHERE id = $1`, [id])).rows[0]?.row;
const remove = async (id: string) => {
  await suite.pool.query("DELETE FROM call_participants WHERE call_id = $1", [id]);
  expect((await suite.pool.query("DELETE FROM calls WHERE id = $1", [id])).rowCount).toBe(1);
};
const exactCopy = (t: Awaited<ReturnType<typeof truth>>) => ({ kind: t.kind, exact: t.exact, answered: t.answered, caller: t.caller });
const EMPTY = { kind: null, exact: null, answered: null, caller: null };

describe("F1: every step (question 1)", () => {
  it.each(["callee", "caller"] as const)("friend: ring, report, accept, end, the row goes (the %s reports)", async (who) => {
    const call = await people.friendCall("ringing");
    const [by, about] = who === "callee" ? [call.callee, call.caller] : [call.caller, call.callee];
    const ringing = await truth(call.id);
    expect(ringing.answered).toBe(false);
    const id = await report(by, about, call.id);
    expect(await seen(id)).toEqual(view(ringing, by));
    expect(await copy(id)).toEqual(exactCopy(ringing));
    expect((await people.action(call.callee, call.id, "accept")).statusCode).toBe(200);
    const accepted = await truth(call.id);
    expect(accepted.answered).toBe(true);
    expect(accepted.exact).not.toBe(ringing.exact);
    expect(await seen(id)).toEqual(view(accepted, by));
    expect((await people.action(call.caller, call.id, "end")).statusCode).toBe(200);
    expect(await truth(call.id)).toEqual(accepted);
    expect(await seen(id)).toEqual(view(accepted, by));
    await remove(call.id);
    expect(await seen(id)).toEqual(view(accepted, by));
    expect(await copy(id)).toEqual(exactCopy(accepted));
  });

  const made = async (kind: "friend" | "practice" | "open", state: string): Promise<TestCall> => {
    if (kind !== "friend") {
      const [caller, callee] = [await people.person(), await people.person()];
      const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { kind });
      return { id: callId, caller, callee };
    }
    const call = await people.friendCall("ringing");
    if (state === "declined") await people.action(call.callee, call.id, "decline");
    if (state === "cancelled") await people.action(call.caller, call.id, "cancel");
    if (state === "expired") { await people.ringOut(suite.pool, call.id); await people.send("GET", `/v1/calls/${call.id}`, call.caller); }
    return call;
  };
  it.each([["friend", "declined"], ["friend", "cancelled"], ["friend", "expired"], ["practice", "accepted"], ["open", "accepted"]] as const)(
    "%s %s, reported by both: the same before and after the row goes", async (kind, state) => {
      const call = await made(kind, state);
      const t = await truth(call.id);
      expect([t.kind, t.answered]).toEqual([kind, kind !== "friend"]);
      const both = [[await report(call.callee, call.caller, call.id), call.callee], [await report(call.caller, call.callee, call.id), call.caller]] as const;
      for (const [id, by] of both) expect(await seen(id)).toEqual(view(t, by));
      if (kind === "practice") expect((await people.action(call.callee, call.id, "end")).statusCode).toBe(200);
      // An open call has no route yet that ends it.
      if (kind === "open") await suite.pool.query("UPDATE calls SET state = 'ended', ended_at = now(), end_kind = 'hangup' WHERE id = $1", [call.id]);
      expect(await truth(call.id)).toEqual(t);
      await remove(call.id);
      for (const [id, by] of both) { expect(await seen(id)).toEqual(view(t, by)); expect(await copy(id)).toEqual(exactCopy(t)); }
    });
});

describe("F2: what the trigger writes (question 2)", () => {
  it("many reports on one call, a preserved, a closed, an opened, a reopened and an expired one, and two closed accounts", async () => {
    const call = await people.friendCall("ringing");
    const other = await people.friendCall("accepted");
    const ids: Array<[string, Person]> = [];
    for (let i = 0; i < 3; i++) {
      ids.push([await report(call.callee, call.caller, call.id), call.callee]);
      ids.push([await report(call.caller, call.callee, call.id), call.caller]);
    }
    const untouched = await report(other.callee, other.caller, other.id);
    const db = await suite.pool.connect();
    await db.query("BEGIN");
    for (const [id] of ids.slice(1, 4)) await openReport(db, "s1", id);
    expect(await closeReport(db, "s1", ids[1]![0], "breach_action", "note of staff")).toBe("closed");
    await db.query("COMMIT");
    db.release();
    expect(await preserveReport(suite.pool, ids[1]![0])).toBe(true);
    expect(await preserveReport(suite.pool, ids[4]![0])).toBe(true);
    await suite.pool.query("UPDATE reports SET retain_until = now() - interval '1 day' WHERE id = $1", [ids[5]![0]]);
    expect((await people.action(call.callee, call.id, "accept")).statusCode).toBe(200);
    await people.action(call.callee, call.id, "end");
    // Both phones register again: both accounts are closed.
    for (const who of [call.caller, call.callee]) {
      expect((await (await people.closing(who))()).statusCode).toBe(201);
    }
    expect((await suite.pool.query("SELECT DISTINCT status FROM accounts WHERE id = ANY($1)",
      [[call.caller.accountId, call.callee.accountId]])).rows).toEqual([{ status: "closed" }]);
    const t = await truth(call.id);
    expect(t.answered).toBe(true);
    const before = await Promise.all(ids.map(([id]) => rest(id)));
    const shownBefore = await Promise.all(ids.map(([id]) => seen(id)));
    const [otherRow, otherCopy] = [await rest(untouched), await copy(untouched)];
    // A deletion that fails afterwards takes the copy back with it: the participants still refer to the call.
    await suite.pool.query("INSERT INTO call_participants (call_id, account_id, identity) VALUES ($1, $2, $3)",
      [call.id, call.caller.accountId, newOpaqueId("part")]);
    await expect(suite.pool.query("DELETE FROM calls WHERE id = $1", [call.id])).rejects.toMatchObject({ code: "23503" });
    expect((await copy(ids[0]![0])).answered).toBe(false);
    await remove(call.id);
    for (const [i, [id, by]] of ids.entries()) {
      expect(await copy(id)).toEqual(exactCopy(t));
      expect(await rest(id)).toEqual(before[i]);
      expect(await seen(id)).toEqual(view(t, by));
      expect(await seen(id)).toEqual(shownBefore[i]);
    }
    expect([await rest(untouched), await copy(untouched)]).toEqual([otherRow, otherCopy]);
  });

  it("reports that name a call of other people, wholly or half, never stop the deletion", async () => {
    const call = await people.friendCall("accepted");
    await people.action(call.caller, call.id, "end");
    const [x, y] = [await people.person(), await people.person()];
    const bare = async (reporter: Person, target: Person) => {
      const id = newOpaqueId("rpt");
      await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
        VALUES ($1,$2,$3,'call','other',$4,now(),now() + interval '1 day')`, [id, reporter.accountId, target.accountId, call.id]);
      return id;
    };
    const strangers = await bare(x, y);
    const calleeHalf = await bare(call.callee, x);
    const callerHalf = await bare(call.caller, x);
    const t = await truth(call.id);
    await remove(call.id);
    expect([await copy(strangers), await copy(calleeHalf), await copy(callerHalf)]).toEqual([EMPTY, EMPTY, exactCopy(t)]);
    expect([await seen(strangers), await seen(calleeHalf)]).toEqual(["not_stored", "not_stored"]);
  });

  it("a report without a call is shown without one; one whose call id has no row and no copy says not stored", async () => {
    const [x, y] = [await people.person(), await people.person()];
    expect((await people.send("POST", "/v1/reports", x, { targetAccountId: y.accountId, context: "profile", category: "other" })).statusCode).toBe(204);
    const id = (await suite.pool.query("SELECT id FROM reports WHERE reporter = $1", [x.accountId])).rows[0].id;
    expect(await seen(id)).toBeNull();
    const gone = newOpaqueId("call");
    await suite.pool.query("INSERT INTO call_refs (id) VALUES ($1)", [gone]);
    const lost = newOpaqueId("rpt");
    await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
      VALUES ($1,$2,$3,'call','other',$4,now(),now() + interval '1 day')`, [lost, x.accountId, y.accountId, gone]);
    expect(await seen(lost)).toBe("not_stored");
  });

  it("many calls in one statement, each with its own reports", async () => {
    const calls = [await people.friendCall("ringing"), await people.friendCall("accepted"), await people.friendCall("ringing")];
    const ids = await Promise.all(calls.map((call) => report(call.callee, call.caller, call.id)));
    await people.action(calls[0]!.callee, calls[0]!.id, "accept");
    const facts = await Promise.all(calls.map((call) => truth(call.id)));
    await suite.pool.query("DELETE FROM call_participants WHERE call_id = ANY($1)", [calls.map((call) => call.id)]);
    expect((await suite.pool.query("DELETE FROM calls WHERE id = ANY($1)", [calls.map((call) => call.id)])).rowCount).toBe(3);
    for (const [i, id] of ids.entries()) expect(await copy(id)).toEqual(exactCopy(facts[i]));
  });

  it("logs none of the facts", () => {
    const text = lines.join("\n");
    expect(text).toContain("/v1/reports");
    for (const word of ["call_kind", "call_at", "call_answered", "call_caller", "acct_"]) expect(text).not.toContain(word);
  });
});
