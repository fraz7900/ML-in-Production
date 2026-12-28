// Point 4: status, body, headers and log line of the calls routes for an old call, an erased call and an id that never was, for
// caller, callee and stranger, for each way in which a pair can end. The erased call goes through the real step.
import { writeFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
const log: string[] = [];
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true }, log: (line) => log.push(line) });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);
const line = (hours: number) => sql("UPDATE erase_line SET line = now() - $1 * interval '1 hour'", [hours]);
type Side = "caller" | "callee";
const other = (side: Side): Side => side === "caller" ? "callee" : "caller";
const ok = (reply: { statusCode: number; body: string }) => { if (reply.statusCode >= 300) throw new Error(`${reply.statusCode} ${reply.body}`); };

// How the pair ends; `by` is the person who acts or on whom staff acts. Then its time is moved 49 hours back.
const age = {
  block: async (call: TestCall) => sql("UPDATE friendships SET removed_at = removed_at - interval '49 hours' WHERE id = $1", [call.friendshipId]),
  deletion: async (_call: TestCall, by: Person) => {
    await sql("UPDATE accounts SET closed_at = closed_at - interval '49 hours' WHERE id = $1 AND closed_at IS NOT NULL", [by.accountId]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - interval '49 hours', due_at = due_at - interval '49 hours',
      sign_in_kept_until = sign_in_kept_until - interval '49 hours' WHERE account_id = $1`, [by.accountId]);
  },
  closing: async (_call: TestCall, by: Person) =>
    sql("UPDATE accounts SET closed_at = closed_at - interval '49 hours' WHERE id = $1", [by.accountId]),
  suspension: async (_call: TestCall, by: Person) => {
    const db = await suite.pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
      await db.query("UPDATE accounts SET barred_at = barred_at - interval '49 hours' WHERE id = $1", [by.accountId]);
      await db.query("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
      await db.query("COMMIT");
    } finally { db.release(); }
  },
};
const act = {
  block: async (call: TestCall, side: Side) => ok(await people.block(call[side], call[other(side)])),
  deletion: async (call: TestCall, side: Side) => ok(await people.send("DELETE", "/v1/account", call[side])),
  closing: async (call: TestCall, side: Side) => ok(await (await people.closing(call[side]))()),
  suspension: async (call: TestCall, side: Side) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call[side].accountId]),
};
type Cause = keyof typeof act;

const DOORS = ["read", "token", "end", "accept", "decline", "cancel", "report"] as const;
async function ask(door: typeof DOORS[number], by: Person, id: string, target: string) {
  log.length = 0;
  const reply = door === "read" ? await people.send("GET", `/v1/calls/${id}`, by)
    : door === "token" ? await people.send("POST", `/v1/calls/${id}/token`, by)
      : door === "report" ? await people.send("POST", "/v1/reports", by, { targetAccountId: target, callId: id, context: "call", category: "other" })
        : await people.action(by, id, door);
  const { date: _date, ...headers } = reply.headers;
  const lines = log.map((entry) => { const { duration: _duration, ...rest } = JSON.parse(entry) as Record<string, unknown>; return rest; });
  return JSON.stringify({ status: reply.statusCode, body: reply.body, headers, log: lines });
}
const said: string[] = [];
const everyLog: string[] = [];
const secrets: string[] = [];

it("the same answer for old, erased and never", async () => {
  const stranger = await people.person();
  let compared = 0, different = 0, asked404 = 0;
  const after = new Map<string, Set<string>>();
  for (const cause of Object.keys(act) as Cause[]) {
    for (const side of ["caller", "callee"] as const) {
      const [old, gone] = [await people.friendCall("accepted"), await people.friendCall("accepted")];
      for (const call of [old, gone]) {
        secrets.push(call.id, call.friendshipId!, call.caller.accountId, call.callee.accountId, call.caller.sessionToken, call.callee.sessionToken);
        // The loop that ends calls of a suspended person does not run here.
        if (cause === "suspension") ok(await people.action(call.caller, call.id, "end"));
        await act[cause](call, side);
        await sql("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
      }
      await line(48);
      // While the call is still known, the two people see the same whatever ended the pair.
      for (const viewer of ["caller", "callee"] as const) {
        for (const door of ["read", "token", "end"] as const) {
          said.push(`KNOWN ${cause} by ${side} | ${viewer} | ${door} | ${(await ask(door, old[viewer], old.id, old[other(viewer)].accountId))
            .replaceAll(old.id, "<id>").replaceAll(old.friendshipId!, "<pair>").replaceAll(old.caller.accountId, "<caller>")
            .replaceAll(old.callee.accountId, "<callee>").replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")}`);
        }
      }
      for (const call of [old, gone]) await age[cause](call, call[side]);
      const step = await eraseCallStep(suite.pool, gone.friendshipId!);
      said.push(`STEP ${cause} by ${side} | ${JSON.stringify(step)}`);
      expect(step.status).toBe(cause === "suspension" ? "not_due" : "deleted_batch");
      if (cause === "suspension") {
        // The step keeps it on purpose. Erase it by hand, only to compare the answers.
        await sql("DELETE FROM call_participants WHERE call_id = $1", [gone.id]);
        await sql("DELETE FROM calls WHERE id = $1", [gone.id]);
      }
      expect((await sql("SELECT id FROM calls WHERE id = ANY($1)", [[old.id, gone.id]])).rows).toEqual([{ id: old.id }]);
      for (const viewer of ["caller", "callee", "stranger"] as const) {
        for (const door of DOORS) {
          const who = (call: TestCall) => viewer === "stranger" ? stranger : call[viewer];
          const target = (call: TestCall) => call[viewer === "caller" ? "callee" : "caller"].accountId;
          const a = await ask(door, who(old), old.id, target(old));
          const b = await ask(door, who(gone), gone.id, target(gone));
          const c = await ask(door, who(old), newOpaqueId("call"), target(old));
          everyLog.push(a, b, c);
          compared++;
          if (a !== b || a !== c) { different++; said.push(`DIFFERENT ${cause} by ${side} | ${viewer} | ${door}\n  old ${a}\n  erased ${b}\n  never ${c}`); }
          if (a.includes('"status":404')) asked404++;
          const key = `${viewer === "stranger" ? "stranger" : viewer === side ? "the one who acts" : "the other"} | ${door}`;
          after.set(key, (after.get(key) ?? new Set()).add(`${cause}: ${a}`));
        }
      }
    }
  }
  for (const [key, set] of after) for (const one of set) said.push(`GONE ${key} | ${one}`);
  const leaks = secrets.filter((secret) => everyLog.some((entry) => entry.includes(secret)));
  const handles = everyLog.filter((entry) => /end_\d/.test(entry)).length;
  said.push(`COMPARED ${compared} groups of three, different ${different}, of them 404 ${asked404}; ids or sign-ins in an answer or log line ${leaks.length}, handles ${handles}`);
  writeFileSync(new URL("answers.txt", import.meta.url), `${said.join("\n")}\n`);
  process.stderr.write(`${said.at(-1)}\n`);
  expect({ different, leaks: leaks.length, handles }).toEqual({ different: 0, leaks: 0, handles: 0 });
}, 240_000);
