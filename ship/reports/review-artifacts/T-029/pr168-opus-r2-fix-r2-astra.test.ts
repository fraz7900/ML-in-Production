// F-T-029-1783. Copy beside pair-lock-harness.ts and run vitest run src/pr159-r2-astra.test.ts.
// Delay delivery of the decideRing statement's result, then move the prior ring's expiry into the past,
// in the locked row and in the row object the POST already read. Every later clock (SQL or node) then sees it
// expired, whatever its SQL text, and no setup step races a deadline.
// F-T-029-2221: pauses on the decideRing statement itself and fails if it never reaches the pause.
// F-T-029-2261: covers the post-decideRing (M1) scenario; pr159-d222-opus.test.ts "before" covers M2.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR #159 Astra round-2 repro", () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 90_000);
  afterAll(async () => { await suite?.close(); }, 30_000);

  it("1783 receive disabled after the decideRing result, before prior ring expiry", async () => {
    const s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 });
    try {
      const [a,b] = await s.users(2);
      const friendshipId = await s.callEnabled(a!,b!);
      const setup = s.role("setup"), poster = s.role("poster");
      const first = await s.send(setup,"POST","/v1/calls",a,{friendshipId});
      expect(first.statusCode).toBe(201);
      const call = first.json<{id:string}>().id;
      const live = async () => (await suite.pool.query(
        "SELECT ring_expires_at > clock_timestamp() AS live FROM calls WHERE id=$1",[call])).rows[0].live;
      let locked = false, paused = false;
      let settingsStatus = 0, stillLive = false, expiredAfter = false;
      const seen: Date[] = [];
      let original = 0;
      poster.pool.on("connect", client => {
        client.query = new Proxy(client.query, {
          apply(target, self, args) {
            const sql = String(args[0]?.text ?? args[0]);
            const result = Promise.resolve(Reflect.apply(target, self, args)).then((r) => {
              for (const row of r?.rows ?? []) for (const value of Object.values(row)) if (value instanceof Date) seen.push(value);
              return r;
            });
            if (/FROM calls WHERE state IN[^]*FOR UPDATE/i.test(sql)) {
              locked = true;
              return result;
            }
            // Anchor: calls/routes.ts decideRing CTE. Refactoring that SQL fails loudly via paused === false.
            if (!locked || paused || !sql.includes("WITH t AS MATERIALIZED")) return result;
            paused = true;
            const own = (text: string, values: unknown[]): Promise<{ rowCount: number | null; rows: { live?: boolean }[] }> =>
              Reflect.apply(target, self, [text, values]);
            return Promise.resolve(result).then(async rows => {
              settingsStatus = (await s.send(setup,"PUT","/v1/me/call-settings",b,
                {receiveCalls:false,quietHours:null})).statusCode;
              stillLive = await live();
              const at: Date = (await suite.pool.query("SELECT clock_timestamp() + interval '5 milliseconds' AS at")).rows[0].at;
              expect((await own("UPDATE calls SET ring_expires_at=$2 WHERE id=$1", [call, at])).rowCount).toBe(1);
              const held = seen.filter((value) => value.getTime() === original);
              expect(held.length).toBeGreaterThan(0);
              for (const value of held) value.setTime(at.getTime());
              await s.until("moved expiry passes", async () => Date.now() > at.getTime() + 20 &&
                (await suite.pool.query("SELECT clock_timestamp() > $1::timestamptz + interval '20 milliseconds' AS past", [at])).rows[0].past, 5000);
              expiredAfter = !(await own("SELECT ring_expires_at > clock_timestamp() AS live FROM calls WHERE id=$1", [call])).rows[0]?.live;
              return rows;
            });
          },
        });
      });
      original = (await suite.pool.query("UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1 RETURNING ring_expires_at",[call])).rows[0].ring_expires_at.getTime();
      const reply = await s.send(poster,"POST","/v1/calls",a,{friendshipId});
      expect(paused, "never reached the decideRing pause point").toBe(true);
      expect([settingsStatus,stillLive]).toEqual([200,true]);
      expect(expiredAfter, "moved expiry did not take effect").toBe(true);
      const states = (await suite.pool.query("SELECT state FROM calls WHERE friendship_id=$1 ORDER BY created_at",[friendshipId])).rows.map(r => r.state);
      expect([reply.statusCode,states], JSON.stringify({paused,settingsStatus,stillLive,expiredAfter,states})).toEqual([409,[expect.any(String)]]);
      expect((await suite.pool.query("SELECT id FROM calls WHERE friendship_id=$1",[friendshipId])).rows).toEqual([{id:call}]);
    } finally {
      await s.finish();
    }
  }, 30_000);
});
