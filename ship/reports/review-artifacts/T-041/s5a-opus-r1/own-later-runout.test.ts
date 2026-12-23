// REVIEW T-041 S5a, point 5: the one path of `later` that the author's tests do not take. A ring that runs out between the look
// at it and the write: the second expiry must not queue a close behind the commit either. Red with MUTANT=laterSecond.
import { endLiveCall } from "../../projects/yaarian/services/backend/src/calls/end.js";
import { lockCall } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { PairLockScenario, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

test("later, ring runs out between the look and the write: recorded, nothing queued behind the commit", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 });
  try {
    const [a, b] = await s.users(2) as [User, User];
    const friendshipId = await s.callEnabled(a, b);
    const callId = ((await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId })).json() as { id: string }).id;
    await suite.pool.query("UPDATE calls SET created_at = created_at - interval '2 min', ring_expires_at = ring_expires_at - interval '2 min' WHERE id = $1", [callId]);
    let closes = 0;
    const deliver = Object.assign(() => undefined, { required: () => { closes += 1; } });
    const services = { pool: suite.pool, config: suite.config, delivery: { event: async () => undefined, standard: () => undefined } } as never;
    await transact(suite.pool, async (db) => {
      const { call, now } = await lockCall(db, callId);
      await endLiveCall(db, deliver, services, call, new Date(now.getTime() - 600_000), { cause: "staff", by: a.accountId, closeRoom: "later" });
    });
    expect((await suite.pool.query("SELECT state FROM calls WHERE id = $1", [callId])).rows[0].state).toBe("expired");
    expect((await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId])).rowCount).toBe(1);
    expect(closes).toBe(0);
  } finally {
    await s.finish();
    await suite.close();
  }
});
