// Probe of the join: S2a's report copy (043) against T1's ended-friendship answers and X1's body limit, real routes only.
import { newOpaqueId } from "../../projects/yaarian/packages/shared/src/index.js";
import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { lockPairKeys } from "../../projects/yaarian/services/backend/src/db.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { readReport } from "../../projects/yaarian/services/backend/src/staff/report.js";
import { callPeople, type Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("join of S2a with main", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 } });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => {
    await app?.close();
    await suite?.close();
    vi.restoreAllMocks();
  });

  const wire = (reply: { statusCode: number; body: string }) => [reply.statusCode, reply.body];
  const missing = [404, '{"error":"not_found"}'];
  const report = (by: Person, about: Person, callId: string, more: object = {}) => people.send("POST", "/v1/reports", by,
    { callId, targetAccountId: about.accountId, context: "call", category: "other", ...more });
  const reports = async (callId: string) => (await suite.pool.query(`SELECT id, reporter, call_kind, call_answered, call_caller,
    call_at IS NOT NULL AS timed FROM reports WHERE call_id = $1 ORDER BY created_at`, [callId])).rows;
  const shown = async (id: string) => {
    const result = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
    return result.answer === "shown" ? result.view.call : result.answer;
  };
  const erase = async (id: string) => {
    await suite.pool.query("DELETE FROM call_participants WHERE call_id = $1", [id]);
    expect((await suite.pool.query("DELETE FROM calls WHERE id = $1", [id])).rowCount).toBe(1);
  };

  it.each(["unfriend", "block"])("a call of an ended friendship (%s) can be reported until the line, chat and calls are 404", async (how) => {
    const { id, caller, callee, friendshipId } = await people.friendCall("accepted");
    await people.action(callee, id, "end");
    if (how === "block") expect((await people.block(caller, callee)).statusCode).toBe(204);
    else await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [friendshipId]);
    // T1: the pair is over for every friendship route.
    expect(wire(await people.send("GET", `/v1/friendships/${friendshipId}/messages`, callee))).toEqual(missing);
    expect(wire(await people.send("POST", "/v1/calls", callee, { friendshipId }))).toEqual(missing);
    // S2a: the report still goes through, with its copy.
    expect((await report(callee, caller, id)).statusCode).toBe(204);
    expect(await reports(id)).toMatchObject([
      { reporter: callee.accountId, call_kind: "friend", call_answered: true, call_caller: caller.accountId, timed: true }]);
    // Past the line: 404 and no new row; the earlier report stays and outlives the call.
    await suite.pool.query("UPDATE friendships SET removed_at = (SELECT line FROM erase_line WHERE id = 1) - interval '1 second' WHERE id = $1",
      [friendshipId]);
    expect(wire(await report(caller, callee, id))).toEqual(missing);
    const kept = await reports(id);
    expect(kept).toHaveLength(1);
    const before = await shown(kept[0].id);
    expect(before).toMatchObject({ kind: "friend", answered: true, by: "reported" });
    await erase(id);
    expect(await shown(kept[0].id)).toEqual(before);
    expect(wire(await report(callee, caller, id))).toEqual(missing);
    expect(wire(await people.action(callee, id, "end"))).toEqual(missing);
  });

  it("an accept that loses its reported call answers 404 and the report keeps the ring as unanswered", async () => {
    const { id, caller, callee } = await people.friendCall("ringing");
    expect((await report(callee, caller, id)).statusCode).toBe(204);
    // A report without a copy, as an older server writes it: only the trigger can fill this one.
    const bare = newOpaqueId("rpt");
    await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
      VALUES ($1,$2,$3,'call','other',$4,now(),now() + interval '1 day')`, [bare, caller.accountId, callee.accountId, id]);
    const reply = await people.whileHeld(async (db) => {
      await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [caller.accountId, callee.accountId], "exclusive");
      await db.query("DELETE FROM call_participants WHERE call_id = $1", [id]);
      await db.query("DELETE FROM calls WHERE id = $1", [id]);
    }, () => people.action(callee, id, "accept"));
    expect(wire(reply)).toEqual(missing);
    const rows = await reports(id);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject({ call_kind: "friend", call_answered: false, call_caller: caller.accountId, timed: true });
    expect(await shown(bare)).toMatchObject({ answered: false, by: "reporter" });
  });

  it("order of answers: message before call, call before the insert; a stranger's call is 404", async () => {
    const { id, caller, callee } = await people.friendCall("ringing");
    const stranger = await people.person();
    expect(wire(await report(callee, caller, id, { context: "chat", messageId: newOpaqueId("msg") }))[0]).not.toBe(204);
    expect(wire(await report(stranger, caller, id))).toEqual(missing);
    expect(await reports(id)).toEqual([]);
  });

  it("the longest call report passes the 16 KiB limit, a body over it is 413 and stores nothing", async () => {
    const { id, caller, callee } = await people.friendCall("ringing");
    const send = (text: string) => app.inject({ method: "POST", url: "/v1/reports",
      headers: { authorization: `Bearer ${callee.sessionToken}`, "content-type": "application/json" },
      payload: `{"callId":"${id}","targetAccountId":"${caller.accountId}","context":"call","category":"other","text":"${text}"}` });
    expect(wire(await send("a".repeat(17_000)))).toEqual([413, '{"error":"bad_request"}']);
    expect(await reports(id)).toEqual([]);
    // 1000 letters, each written as a six-byte escape.
    expect((await send("\\u0416".repeat(1000))).statusCode).toBe(204);
    expect(await reports(id)).toHaveLength(1);
  });
});
