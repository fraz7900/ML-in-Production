// T-029 S4 round-1 fix pass (PR #160): a mint refused for the requester's own OFF (or any definitive relationship reason) is decided by
// a coherent plain read BEFORE the probe and before any lock. Repros of F-T-029-1821 (regression: a rotating generation turned the 403
// into a 503), F-T-029-1822 (the requester waited on the friend's parked revoke) and F-T-029-1843 (a refused mint still probed LiveKit).
// Reviewer repro: ship/reports/review-artifacts/T-029/pr160-astra.test.ts. Red on head 7c1e0b5 for the reasons in each title.
import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import { outcome, PairLockScenario, tableLock } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

describe.skipIf(skipDbTests)("T-029 S4 mint refusal before the probe and the locks", { timeout: 40_000 }, () => {
  let cleanup: Array<() => Promise<void>> = [];
  afterEach(async () => { for (const fn of cleanup.reverse()) await fn(); cleanup = []; });

  // An accepted call whose requester V has already switched its own consent OFF.
  async function offRequester() {
    const db = await isolatedDatabase();
    const stub = roomStub();
    const s = new PairLockScenario(db, { CONSENT_V3_ENABLED: true }, stub.media);
    cleanup.push(async () => { stub.releaseAll(); await s.finish(); await db.close(); });
    const [v, f] = await s.users(2);
    const id = await s.callEnabled(v!, f!);
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
    expect(created.statusCode).toBe(201);
    const callId = created.json<{ id: string }>().id;
    const url = `/v1/calls/${callId}`;
    expect((await s.send(setup, "POST", `${url}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    const consent = `/friendships/${id}/call-consent`;
    expect((await s.send(setup, "PUT", `/v1${consent}`, v, { friendshipId: id, enabled: false })).statusCode).toBe(200);
    const mint = (role = s.role("viewer")) => s.send(role, "POST", `${url}/token`, v);
    const twin = await mint(setup);
    expect(twin.statusCode).toBe(403);
    return { db, stub, s, v: v!, f: f!, id, callId, consent, mint, twin };
  }

  // F-T-029-1821 + 1843. Red on head: the probe runs first and a rotation during it ends in 503 internal; and the probe was called.
  it("1821/1843: an already-OFF requester gets the idle 403 with no probe even if the generation rotates", async () => {
    const { db, stub, callId, mint, twin } = await offRequester();
    const probe = stub.media.probe;
    let rotations = 0;
    stub.media.probe = async (name) => {
      const old = await probe(name);
      rotations += 1;
      const next = { nonce: `room_new${rotations}`, sid: `RM_new${rotations}` };
      await db.pool.query("UPDATE calls SET room_nonce=$2, room_sid=$3 WHERE id=$1", [name, next.nonce, next.sid]);
      stub.rooms.set(name, next);
      return old;
    };
    const before = stub.probes();
    const reply = await mint();
    expect([reply.statusCode, reply.json(), rotations, stub.probes() - before]).toEqual([403, twin.json(), 0, 0]);
    expect(callId).toBeTruthy();
  });

  // F-T-029-1822. Red on head: lockCall asks for the call row FOR UPDATE before the refusal, behind F's parked v3 OFF.
  it("1822: an already-OFF requester does not wait on the friend's parked v3 revoke", async () => {
    const { s, f, id, consent, mint } = await offRequester();
    const [viewer, friend, holder] = [s.role("viewer"), s.role("friend"), s.role("holder")];
    const gate = await s.hold(holder, [tableLock("consents")]);
    const off = await s.park(friend, () => s.send(friend, "PUT", `/v3${consent}`, f, {
      friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1,
    }), holder);
    const verdict = await s.observe(viewer, friend, () => mint(viewer));
    await gate.release();
    expect((await off.promise).statusCode).toBe(200);
    expect(await outcome(verdict)).toBe("completed:403:1");
  });

  // F-T-029-1843, the other refusals named in the brief: no probe call for any definitive refusal.
  it.each([
    ["blocked", async (c: Awaited<ReturnType<typeof offRequester>>) => {
      await c.db.pool.query("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [c.f.accountId, c.v.accountId]);
    }],
  ])("1843: a mint refused because the pair is %s makes no probe call", async (_name, arrange) => {
    const c = await offRequester();
    await c.db.pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [c.id, c.v.accountId]);
    await arrange(c);
    const before = c.stub.probes();
    expect((await c.mint()).statusCode).toBe(403);
    expect(c.stub.probes() - before).toBe(0);
  });
});
