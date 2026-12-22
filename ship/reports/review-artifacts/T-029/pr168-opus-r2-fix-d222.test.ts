// D-222 Opus narrow check of PR #159 F-T-029-1783 (committed by F-T-029-2221). Run alone with vitest.
// Pauses the POST transaction under its locks around the single decision statement (calls/routes.ts decideRing,
// anchored by its SQL text "WITH t AS MATERIALIZED"), changes the callee's receive setting while the prior ring is live,
// then moves the prior ring's expiry into the past, in the locked row and in the row object the POST already read. Every
// later clock (SQL or node) then sees it expired, whatever its SQL text, and no setup step races a deadline.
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
      let locked = false, paused = false, settingsStatus = 0, stillLive = false, expiredAfter = false;
      const seen: Date[] = [];
      let original = 0;
      const interlude = async (own: (sql: string, values: unknown[]) => Promise<{ rowCount: number | null; rows: { live?: boolean }[] }>) => {
        settingsStatus = (await s.send(setup, "PUT", "/v1/me/call-settings", b, { receiveCalls: false, quietHours: null })).statusCode;
        stillLive = await live();
        const at: Date = (await suite.pool.query("SELECT clock_timestamp() + interval '5 milliseconds' AS at")).rows[0].at;
        expect((await own("UPDATE calls SET ring_expires_at=$2 WHERE id=$1", [call, at])).rowCount).toBe(1);
        const held = seen.filter((value) => value.getTime() === original);
        expect(held.length).toBeGreaterThan(0);
        for (const value of held) value.setTime(at.getTime());
        await s.until("moved expiry passes", async () => Date.now() > at.getTime() + 20 &&
          (await suite.pool.query("SELECT clock_timestamp() > $1::timestamptz + interval '20 milliseconds' AS past", [at])).rows[0].past, 5000);
        expiredAfter = !(await own("SELECT ring_expires_at > clock_timestamp() AS live FROM calls WHERE id=$1", [call])).rows[0]?.live;
      };
      poster.pool.on("connect", (client) => {
        client.query = new Proxy(client.query, {
          apply(target, self, args) {
            const sql = String(args[0]?.text ?? args[0]);
            const send = () => Promise.resolve(Reflect.apply(target, self, args)).then((r) => {
              for (const row of r?.rows ?? []) for (const value of Object.values(row)) if (value instanceof Date) seen.push(value);
              return r;
            });
            if (/FROM calls WHERE state IN[^]*FOR UPDATE/i.test(sql)) {
              locked = true;
              return send();
            }
            // Anchor: calls/routes.ts decideRing CTE. Refactoring that SQL fails loudly via paused === false.
            if (!locked || paused || !sql.includes("WITH t AS MATERIALIZED")) return send();
            paused = true;
            const own = (text: string, values: unknown[]) => Reflect.apply(target, self, [text, values]);
            if (where === "before") return interlude(own).then(send);
            return Promise.resolve(send()).then(async (rows) => { await interlude(own); return rows; });
          },
        });
      });
      original = (await suite.pool.query("UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1 RETURNING ring_expires_at", [call])).rows[0].ring_expires_at.getTime();
      const reply = await s.send(poster, "POST", "/v1/calls", a, { friendshipId });
      const rows = (await suite.pool.query("SELECT id, state FROM calls WHERE friendship_id=$1 ORDER BY created_at", [friendshipId])).rows;
      return { paused, settingsStatus, stillLive, expiredAfter, status: reply.statusCode, error: reply.json().error, rows, call };
    } finally {
      await s.finish();
    }
  }

  it("1783 after: the statement's own time stamps the expiry (prior ring live at that instant -> 409, no new row)", async () => {
    const r = await run("after");
    expect([r.paused, r.settingsStatus, r.stillLive], JSON.stringify(r)).toEqual([true, 200, true]);
    expect(r.expiredAfter, JSON.stringify(r)).toBe(true);
    expect([r.status, r.rows.length], JSON.stringify(r)).toEqual([409, 1]);
  }, 30_000);

  it("1783 before: a setting changed before the statement is seen by it (receiving_off, no new row)", async () => {
    const r = await run("before");
    expect([r.paused, r.settingsStatus, r.stillLive], JSON.stringify(r)).toEqual([true, 200, true]);
    expect(r.expiredAfter, JSON.stringify(r)).toBe(true);
    expect([r.status, r.error, r.rows.length], JSON.stringify(r)).toEqual([409, "receiving_off", 1]);
  }, 30_000);
});
