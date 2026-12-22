// T-029 S4 narrow pass (PR #160 round 2), F-T-029-1901: a call past its deadline is expired under the locks and never probed.
// Reviewer repro: ship/reports/review-artifacts/T-029/pr160-r2-astra-deadline.test.ts. Red on b5c97f4.
import { expect, it } from "vitest";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

for (const rotate of [false, true]) {
  it.skipIf(skipDbTests)("expires an overdue call without probing for an unknown accepting session, rotate=" + rotate, async () => {
    const db = await isolatedDatabase();
    const stub = roomStub();
    const s = new PairLockScenario(db, { CONSENT_V3_ENABLED: true }, stub.media);
    try {
      const [v, f] = await s.users(2);
      const friendshipId = await s.callEnabled(v!, f!);
      const setup = s.role("setup");
      const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId });
      expect(created.statusCode).toBe(201);
      const callId = created.json<{ id: string }>().id;
      const url = "/v1/calls/" + callId;
      expect((await s.send(setup, "POST", url + "/actions", f, { callId, action: "accept" })).statusCode).toBe(200);
      await db.pool.query("UPDATE calls SET accepted_at = clock_timestamp() - interval '3 days', accept_session_digest = NULL WHERE id = $1", [callId]);
      const before = stub.probes();
      const probe = stub.media.probe;
      if (rotate) stub.media.probe = async (name) => {
        const old = await probe(name);
        const n = stub.probes();
        const next = { nonce: "room_new" + n, sid: "RM_new" + n };
        await db.pool.query("UPDATE calls SET room_nonce=$2, room_sid=$3 WHERE id=$1", [name, next.nonce, next.sid]);
        stub.rooms.set(name, next);
        return old;
      };
      const reply = await s.send(setup, "POST", url + "/token", f);
      const state = (await db.pool.query("SELECT state FROM calls WHERE id=$1", [callId])).rows[0].state;
      expect([reply.statusCode, reply.json(), state, stub.probes() - before]).toEqual([403, { error: "not_accepted" }, "ended", 0]);
    } finally {
      stub.releaseAll();
      await s.finish();
      await db.close();
    }
  }, 40000);
}
