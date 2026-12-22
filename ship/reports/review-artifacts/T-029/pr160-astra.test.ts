// Run as services/backend/src/pr160-astra.test.ts. On 9aee9bb also copy the S4 test-room-media.ts fixture.
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { outcome, PairLockScenario, tableLock } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

for (const scenario of ["1821: changing generation", "1822: friend's parked v3 OFF"] as const) {
  it.skipIf(skipDbTests)(scenario + " cannot change a mint refusal when my consent is already OFF", async () => {
    const db = await isolatedDatabase();
    const stub = roomStub();
    const s = new PairLockScenario(db, { CONSENT_V3_ENABLED: true }, stub.media);
    try {
      const [v, f] = await s.users(2);
      const id = await s.callEnabled(v!, f!);
      const setup = s.role("setup");
      const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
      expect(created.statusCode).toBe(201);
      const callId = created.json<{ id: string }>().id;
      const url = "/v1/calls/" + callId;
      expect((await s.send(setup, "POST", url + "/actions", f, { callId, action: "accept" })).statusCode).toBe(200);
      const consent = "/friendships/" + id + "/call-consent";
      expect((await s.send(setup, "PUT", "/v1" + consent, v, { friendshipId: id, enabled: false })).statusCode).toBe(200);
      const viewer = s.role("viewer"), friend = s.role("friend");
      const mint = () => s.send(viewer, "POST", url + "/token", v);
      const twin = await mint();
      expect(twin.statusCode).toBe(403);
      if (scenario.startsWith("1821")) {
        const probe = stub.media.probe;
        let n = 0;
        stub.media.probe = async (name) => {
          const old = await probe(name);
          const next = { nonce: "room_new" + ++n, sid: "RM_new" + n };
          // Same concurrent repair simulation as rooms-s4.test.ts, one rotation during each probe.
          await db.pool.query("UPDATE calls SET room_nonce=$2, room_sid=$3 WHERE id=$1", [name, next.nonce, next.sid]);
          stub.rooms.set(name, next);
          return old;
        };
        const reply = await mint();
        expect([reply.statusCode, reply.json(), n]).toEqual([403, twin.json(), 0]);
      } else {
        // F reaches DELETE after lockLiveCalls takes KS. Plain SELECTs still run.
        const holder = s.role("holder");
        const gate = await s.hold(holder, [tableLock("consents")]);
        const off = await s.park(friend, () => s.send(friend, "PUT", "/v3" + consent, f, {
          friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1,
        }), holder);
        const verdict = await s.observe(viewer, friend, mint);
        await gate.release();
        expect((await off.promise).statusCode).toBe(200);
        expect(await outcome(verdict)).toBe("completed:403:1");
      }
    } finally { await s.finish(); await db.close(); }
  }, 20000);
}
