// What staff see of a reported call, against the call row itself, through the real routes.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { readReport } from "@src/staff/report.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
const lines: string[] = [];
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
    log: (line: string) => { lines.push(line); } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { await app?.close(); await suite?.close(); vi.restoreAllMocks(); });

const report = async (by: Person, about: Person, callId: string) => {
  const reply = await people.send("POST", "/v1/reports", by, { targetAccountId: about.accountId, context: "call", category: "harassment", callId });
  return { status: reply.statusCode, body: reply.body };
};
const idOf = async (callId: string, by: Person) => (await suite.pool.query<{ id: string }>(
  "SELECT id FROM reports WHERE call_id = $1 AND reporter = $2", [callId, by.accountId])).rows[0]!.id;
const seen = async (id: string) => {
  const answer = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
  if (answer.answer !== "shown") throw new Error(answer.answer);
  return answer.view.call;
};
// The four facts as staff/report.ts of the base reads them.
const truth = async (callId: string, by: Person) => {
  const row = (await suite.pool.query(`SELECT kind, COALESCE(accepted_at, created_at) AS at, accepted_at IS NOT NULL AS answered, caller
    FROM calls WHERE id = $1`, [callId])).rows[0];
  return { kind: row.kind, at: row.at, answered: row.answered, by: row.caller === by.accountId ? "reporter" : "reported" };
};

describe("R1: a friend call reported while it rings", () => {
  it.each(["callee", "caller"] as const)("staff see the accepted call as before the slice (the %s reports)", async (who) => {
    const call = await people.friendCall("ringing");
    const [by, about] = who === "callee" ? [call.callee, call.caller] : [call.caller, call.callee];
    expect(await report(by, about, call.id)).toEqual({ status: 204, body: "" });
    const id = await idOf(call.id, by);
    expect(await seen(id)).toEqual(await truth(call.id, by));
    expect((await people.action(call.callee, call.id, "accept")).statusCode).toBe(200);
    await people.action(call.callee, call.id, "end");
    const now = await truth(call.id, by);
    expect(now.answered).toBe(true);
    // Acceptance point S2a.3: "What it shows does not change while the call is there".
    expect(await seen(id)).toEqual(now);
    // ... "and it is the same when the call row is gone".
    await suite.pool.query("DELETE FROM call_participants WHERE call_id = $1", [call.id]);
    await suite.pool.query("DELETE FROM calls WHERE id = $1", [call.id]);
    expect(await seen(id)).toEqual(now);
  });
});

describe("R2: every kind, both directions", () => {
  const made = async (kind: "friend" | "practice" | "open", state: string): Promise<TestCall> => {
    if (kind === "friend") {
      const call = await people.friendCall(state === "accepted" || state === "ended" ? "accepted" : "ringing");
      if (state === "ended") await people.action(call.caller, call.id, "end");
      if (state === "declined") await people.action(call.callee, call.id, "decline");
      if (state === "cancelled") await people.action(call.caller, call.id, "cancel");
      if (state === "expired") { await people.ringOut(suite.pool, call.id); await people.send("GET", `/v1/calls/${call.id}`, call.caller); }
      return call;
    }
    const [caller, callee] = [await people.person(), await people.person()];
    const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { kind, state: state as "accepted" });
    return { id: callId, caller, callee };
  };
  it.each([["friend", "accepted"], ["friend", "ended"], ["friend", "declined"], ["friend", "cancelled"], ["friend", "expired"],
    ["practice", "accepted"], ["open", "accepted"]] as const)("%s %s", async (kind, state) => {
    const call = await made(kind, state);
    for (const [by, about] of [[call.callee, call.caller], [call.caller, call.callee]] as const) {
      expect(await report(by, about, call.id)).toEqual({ status: 204, body: "" });
      const id = await idOf(call.id, by);
      expect(await seen(id)).toEqual(await truth(call.id, by));
      const { rows } = await suite.pool.query(`SELECT r.call_at = COALESCE(c.accepted_at, c.created_at) AS exact, r.call_kind = c.kind AS kind,
        r.call_caller = c.caller AS caller FROM reports r JOIN calls c ON c.id = r.call_id WHERE r.id = $1`, [id]);
      expect(rows).toEqual([{ exact: true, kind: true, caller: true }]);
    }
  });
  it("refuses a stranger, another pair and an unknown call alike, and writes nothing", async () => {
    const call = await people.friendCall("accepted");
    const stranger = await people.person();
    const before = (await suite.pool.query("SELECT count(*)::int AS n FROM reports")).rows[0].n;
    const replies = [await report(stranger, call.caller, call.id), await report(call.caller, stranger, call.id),
      await report(stranger, call.caller, newOpaqueId("call"))];
    expect(new Set(replies.map((r) => `${r.status} ${r.body}`)).size).toBe(1);
    expect(replies[0]!.status).toBe(404);
    expect((await suite.pool.query("SELECT count(*)::int AS n FROM reports")).rows[0].n).toBe(before);
  });
  it("a closed account can be reported about its call and the check holds; a second account of the phone is another person", async () => {
    const call = await people.friendCall("accepted");
    const again = await people.closing(call.caller);
    const reply = await again();
    expect(reply.statusCode).toBe(201);
    const living = reply.json<Person>();
    expect((await report(call.callee, call.caller, call.id)).status).toBe(204);
    expect((await report(call.callee, living, call.id)).status).toBe(404);
    const id = await idOf(call.id, call.callee);
    expect(await seen(id)).toEqual(await truth(call.id, call.callee));
  });
  it("logs none of the facts", async () => {
    const text = lines.join("\n");
    expect(text).toContain("/v1/reports");
    for (const word of ["call_kind", "call_at", "call_answered", "call_caller"]) expect(text).not.toContain(word);
  });
});

describe("R3: the text of the time on the way", () => {
  const zones = ["UTC", "Asia/Kathmandu", "Asia/Kolkata", "America/St_Johns", "Australia/Lord_Howe"];
  it.each(["ISO", "SQL, DMY", "SQL, MDY", "Postgres", "German"])("DateStyle %s", async (style) => {
    const wrong: string[] = [];
    for (const zone of zones) {
      const url = new URL(suite.config.DATABASE_URL);
      const spaced = (text: string) => text.replaceAll(" ", "\\ ");
      url.searchParams.set("options", `${url.searchParams.get("options")} -c TimeZone=${zone} -c DateStyle=${spaced(style)}`);
      const pool = createAppPool(url.href);
      try {
        expect((await pool.query("SHOW TimeZone")).rows[0].TimeZone).toBe(zone);
        for (const at of ["2026-12-24T10:21:22.123456Z", "2026-04-04T14:45:00.000001Z"]) {
          const text = (await pool.query("SELECT $1::timestamptz::text AS at", [at])).rows[0].at as string;
          const same = await pool.query("SELECT $1::timestamptz = $2::timestamptz AS same", [text, at]).then((r) => r.rows[0].same as boolean, (e: Error) => e.message);
          if (same !== true) wrong.push(`${zone} ${text} ${String(same)}`);
        }
      } finally { await pool.end(); }
    }
    process.stdout.write(`STYLE ${style}: ${wrong.length === 0 ? "exact" : wrong.join(" | ")}\n`);
    if (style === "ISO") expect(wrong).toEqual([]);
  });
});
