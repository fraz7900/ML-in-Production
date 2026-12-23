// REVIEW T-041 S5a, point 2, forced order: a writer without the pair key (ring sweep) has written the row and not committed when the
// block arrives. The block must wait, see `expired`, be stored, and send no second ending. Red with MUTANT=blockNoLock.
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { PairLockScenario, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

test("the sweep has the row, uncommitted, when the block arrives", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 });
  const events: string[] = [];
  vi.spyOn(Delivery.prototype, "event").mockImplementation(async (_accounts, body) => { events.push(body.type); });
  try {
    const [a, b] = await s.users(2) as [User, User];
    const friendshipId = await s.callEnabled(a, b);
    const callId = ((await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId })).json() as { id: string }).id;
    await suite.pool.query("UPDATE calls SET created_at = created_at - interval '2 min', ring_expires_at = ring_expires_at - interval '2 min' WHERE id = $1", [callId]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    events.length = 0;
    const sweep = await suite.pool.connect();
    await sweep.query("BEGIN");
    await sweep.query("UPDATE calls SET state = 'expired' WHERE id = $1", [callId]);
    await sweep.query("INSERT INTO room_cleanup (call_id) VALUES ($1) ON CONFLICT (call_id) DO UPDATE SET retry_at = clock_timestamp()", [callId]);
    const parked = await s.park(s.role("block"), () => s.send(s.role("block"), "POST", "/v1/blocks", b, { accountId: a.accountId }));
    await sweep.query("COMMIT");
    sweep.release();
    const reply = await parked.promise;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await suite.pool.query("SELECT state FROM calls WHERE id = $1", [callId])).rows[0].state).toBe("expired");
    expect((await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [b.accountId])).rowCount).toBe(1);
    expect(reply.statusCode).toBe(204);
    expect(events).toEqual(["block.applied"]);
  } finally {
    vi.restoreAllMocks();
    await s.finish();
    await suite.close();
  }
});
