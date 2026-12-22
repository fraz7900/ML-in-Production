// D-222 Opus narrow check of PR #159 F-T-029-1783 (committed by F-T-029-2221). Run alone with vitest.
// Pauses the POST transaction under its locks around the single decision statement (matched by its SQL text), changes the
// callee's receive setting and lets the prior ring expire during the pause. No SQL or result is changed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Where = "before" | "after";

describe.skipIf(skipDbTests)("D-222 Opus 1783 decision-statement pauses", () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 90_000);
  afterAll(async () => { await suite?.close(); }, 30_000);

  async function run(where: Where) {
    const s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 });
    try {
      const [a, b] = await s.users(2);
      const friendshipId = await s.callEnabled(a!, b!);
      const setup = s.role("setup"), poster = s.role("poster");
      const first = await s.send(setup, "POST", "/v1/calls", a, { friendshipId });
      expect(first.statusCode).toBe(201);
      const call = first.json<{ id: string }>().id;
      const live = async () => (await suite.pool.query(
        "SELECT ring_expires_at > clock_timestamp() AS live FROM calls WHERE id=$1", [call])).rows[0].live;
      let locked = false, paused = false, settingsStatus = 0, stillLive = false;
      const interlude = async () => {
        settingsStatus = (await s.send(setup, "PUT", "/v1/me/call-settings", b, { receiveCalls: false, quietHours: null })).statusCode;
        stillLive = await live();
        await s.until("prior ring expires", async () => !(await live()), 6000);
      };
      poster.pool.on("connect", (client) => {
        client.query = new Proxy(client.query, {
          apply(target, self, args) {
            const sql = String(args[0]?.text ?? args[0]);
            if (/FROM calls WHERE state IN[^]*FOR UPDATE/i.test(sql)) locked = true;
            const hit = locked && !paused && sql.includes("WITH t AS MATERIALIZED");
            if (!hit) return Reflect.apply(target, self, args);
            paused = true;
            if (where === "before") return interlude().then(() => Reflect.apply(target, self, args));
            return Promise.resolve(Reflect.apply(target, self, args)).then(async (rows) => { await interlude(); return rows; });
          },
        });
      });
      await suite.pool.query("UPDATE calls SET ring_expires_at=clock_timestamp()+interval '3 seconds' WHERE id=$1", [call]);
      const reply = await s.send(poster, "POST", "/v1/calls", a, { friendshipId });
      const rows = (await suite.pool.query("SELECT id, state FROM calls WHERE friendship_id=$1 ORDER BY created_at", [friendshipId])).rows;
      return { paused, settingsStatus, stillLive, status: reply.statusCode, error: reply.json().error, rows, call };
    } finally {
      await s.finish();
    }
  }

  it("1783 after: the statement's own time stamps the expiry (prior ring live at that instant -> 409, no new row)", async () => {
    const r = await run("after");
    expect([r.paused, r.settingsStatus, r.stillLive], JSON.stringify(r)).toEqual([true, 200, true]);
    expect([r.status, r.rows.length], JSON.stringify(r)).toEqual([409, 1]);
  }, 30_000);

  it("1783 before: a setting changed before the statement is seen by it (receiving_off, no new row)", async () => {
    const r = await run("before");
    expect([r.paused, r.settingsStatus, r.stillLive], JSON.stringify(r)).toEqual([true, 200, true]);
    expect([r.status, r.error, r.rows.length], JSON.stringify(r)).toEqual([409, "receiving_off", 1]);
  }, 30_000);
});
