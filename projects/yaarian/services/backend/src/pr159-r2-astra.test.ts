// F-T-029-1783. Copy beside pair-lock-harness.ts and run vitest run src/pr159-r2-astra.test.ts.
// Delay delivery of the decideRing statement's result, then advance the poster session's clock reads past ring_expires_at.
// F-T-029-2221: pauses on the decideRing statement itself and fails if it never reaches the pause.
// F-T-029-2261: covers the post-decideRing (M1) scenario; pr159-d222-opus.test.ts "before" covers M2.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const CLOCK_READ = "SELECT clock_timestamp() AS now";
const ADVANCED_CLOCK_READ = "SELECT (clock_timestamp() + interval '2 hours') AS now";

function advanceClock(arg: unknown): unknown {
  if (typeof arg === "string") return arg.replace(CLOCK_READ, ADVANCED_CLOCK_READ);
  if (arg && typeof arg === "object" && "text" in arg && typeof arg.text === "string") {
    return { ...arg, text: arg.text.replace(CLOCK_READ, ADVANCED_CLOCK_READ) };
  }
  return arg;
}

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
      let locked = false, paused = false, expired = false;
      let settingsStatus = 0, stillLive = false;
      poster.pool.on("connect", client => {
        client.query = new Proxy(client.query, {
          apply(target, self, args) {
            const sql = String(args[0]?.text ?? args[0]);
            const nextArgs = expired && sql.includes(CLOCK_READ) ? [advanceClock(args[0]), ...args.slice(1)] : args;
            const result = Reflect.apply(target, self, nextArgs);
            if (/FROM calls WHERE state IN[^]*FOR UPDATE/i.test(sql)) locked = true;
            // Anchor: calls/routes.ts decideRing CTE. Refactoring that SQL fails loudly via paused === false.
            if (!locked || paused || !sql.includes("WITH t AS MATERIALIZED")) return result;
            paused = true;
            return Promise.resolve(result).then(async rows => {
              settingsStatus = (await s.send(setup,"PUT","/v1/me/call-settings",b,
                {receiveCalls:false,quietHours:null})).statusCode;
              stillLive = await live();
              // Advance only the poster session's clock reads past ring_expires_at (cannot UPDATE the locked calls row here).
              expired = true;
              return rows;
            });
          },
        });
      });
      await suite.pool.query("UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",[call]);
      const reply = await s.send(poster,"POST","/v1/calls",a,{friendshipId});
      expect(paused, "never reached the decideRing pause point").toBe(true);
      expect([settingsStatus,stillLive]).toEqual([200,true]);
      const states = (await suite.pool.query("SELECT state FROM calls WHERE friendship_id=$1 ORDER BY created_at",[friendshipId])).rows.map(r => r.state);
      expect([reply.statusCode,states], JSON.stringify({paused,settingsStatus,stillLive,states})).toEqual([409,[expect.any(String)]]);
      expect((await suite.pool.query("SELECT id FROM calls WHERE friendship_id=$1",[friendshipId])).rows).toEqual([{id:call}]);
    } finally {
      await s.finish();
    }
  }, 30_000);
});
