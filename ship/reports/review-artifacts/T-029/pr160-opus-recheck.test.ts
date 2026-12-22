// F-T-029-1841 (PR #160, Opus round 1): the mint snapshot recheck has 7 fields, but removing any single one (and even all
// five of state, accept_session_digest, provisioned_once, provisioning, cleanup) leaves every S4 test green. This repro isolates the
// `provisioning` field: the pending attempt is replaced (P1 -> P2) while the probe is parked, and calls.room_nonce / room_sid
// stay NULL, so only the provisioning nonce tells the snapshots apart.
// Expected (head 7c1e0b5): green (the recheck sees P1 != P2, re-probes, finds P2's room, settles it, mints 200).
// Mutant `a.provisioning === b.provisioning` -> `true`: red (the stale P1 probe is matched against pending P2: 503 internal).
// Place in projects/yaarian/services/backend/src/ and run: npx vitest run src/pr160-opus-recheck.test.ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

describe.skipIf(skipDbTests)("F-T-029-1841 mint recheck: the provisioning field alone", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  let stub: ReturnType<typeof roomStub>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => {
    stub = roomStub();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }, stub.media);
  });
  afterEach(async () => { stub.releaseAll(); await s.finish(); });

  it("a pending attempt replaced while the probe is parked is re-probed, not matched against the stale probe", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const created = await s.send(s.role("setup"), "POST", "/v1/calls", v, { friendshipId: id });
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    expect((await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/token`, f)).statusCode).toBe(200);
    // A pending repair attempt P1 whose room already arrived; the retained generation is cleared as reserveProvisioning does.
    await suite.pool.query("UPDATE calls SET room_nonce = NULL, room_sid = NULL WHERE id = $1", [callId]);
    await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_P1', 'repair', 'ambiguous')", [callId]);
    stub.rooms.set(callId, { nonce: "room_P1", sid: "RM_P1" });
    const probing = stub.armProbe();
    const minting = s.start(() => s.send(s.role("friend"), "POST", `/v1/calls/${callId}/token`, f));
    await probing.entered;
    // P1 is replaced by P2 (nonce and SID columns on calls unchanged: both NULL), and P2's room arrives.
    await suite.pool.query("UPDATE room_provisioning SET nonce = 'room_P2' WHERE call_id = $1", [callId]);
    stub.rooms.set(callId, { nonce: "room_P2", sid: "RM_P2" });
    probing.release();
    const reply = await minting.promise;
    expect(reply.statusCode).toBe(200);
    const row = await suite.pool.query<{ nonce: string }>("SELECT room_nonce AS nonce FROM calls WHERE id = $1", [callId]);
    expect(row.rows).toEqual([{ nonce: "room_P2" }]);
  });
});
