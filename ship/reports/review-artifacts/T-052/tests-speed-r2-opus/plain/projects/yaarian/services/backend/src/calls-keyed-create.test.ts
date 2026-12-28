// T-029 S3b (calls/**): call creation and replacement as the keyed class of docs/lock-coupling-design.md section 3 (A S, P S, C X,
// FU on the previous live call), with the `occupied` probe BEFORE any lock and one statement deciding under the locks.
// Rows: H-110 (V's chat, report and block with F complete while F's replacing POST is parked inside the `occupied` RPC) and
// H-102a (creation holds C X, F's OFF is parked behind it, commits after the call row exists, and the call stays live).
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ERA = 1;

// A room stub whose `occupied` RPC can be held until the test releases it.
function parkedOccupiedMedia() {
  let gate: { enter: () => void; released: Promise<void> } | undefined;
  const releases: Array<() => void> = [];
  const arm = () => {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => { enter = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    gate = { enter, released };
    releases.push(release);
    return { entered, release };
  };
  const media: Media = {
    probe: async () => null,
    open: async (id) => `RM_${id}`,
    occupied: async () => {
      const held = gate;
      gate = undefined;
      if (held) { held.enter(); await held.released; }
      return true;
    },
    close: async () => undefined,
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  return { media, arm, releaseAll: () => releases.forEach((release) => release()) };
}

describe.skipIf(skipDbTests)("T-029 S3b keyed call creation (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  let m: ReturnType<typeof parkedOccupiedMedia>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => {
    m = parkedOccupiedMedia();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }, m.media);
  });
  afterEach(async () => { m.releaseAll(); await s.finish(); });

  const post = (role: Role, user: User, friendshipId: string) => s.send(role, "POST", "/v1/calls", user, { friendshipId });
  const stateOf = async (callId: string) =>
    (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId])).rows[0]?.state;

  // V rings F and F accepts: an accepted call of the pair, so F's next POST has a previous live call to probe.
  async function acceptedPair() {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const setup = s.role("setup");
    const created = await post(setup, v!, id);
    expect(created.statusCode).toBe(201);
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    return { f: f!, v: v!, id, callId };
  }

  describe("H-110: F's POST call with a previous accepted call, parked inside the occupied RPC", () => {
    async function parkedReplacement() {
      const made = await acceptedPair();
      const friend = s.role("friend");
      const probing = m.arm();
      const replacing = s.start(() => post(friend, made.f, made.id));
      await probing.entered;
      return { ...made, friend, replacing };
    }

    it("V's chat to F completes", async () => {
      const { v, id, friend } = await parkedReplacement();
      const viewer = s.role("viewer");
      const verdict = await s.observe(viewer, friend, () => s.chat(id, v, viewer));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(201);
    });

    it("V's report of F completes", async () => {
      const { f, v, friend } = await parkedReplacement();
      const viewer = s.role("viewer");
      const verdict = await s.observe(viewer, friend, () => s.send(viewer, "POST", "/v1/reports", v,
        { targetAccountId: f.accountId, category: "other", context: "profile" }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
    });

    it("V's block of F completes", async () => {
      const { f, v, friend } = await parkedReplacement();
      const viewer = s.role("viewer");
      const verdict = await s.observe(viewer, friend, () => s.send(viewer, "POST", "/v1/blocks", v, { accountId: f.accountId }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
    });
  });

  describe("recheck under the locks and the POST warm-up edge (D-215 flag)", () => {
    const callKeyExclusive = (a: User, b: User): Array<string | [string, unknown[]]> => [[
      "SELECT pg_advisory_xact_lock(lo, -hi) FROM (SELECT min(lock_seq) AS lo, max(lock_seq) AS hi FROM accounts WHERE id = ANY($1)) AS seq",
      [[a.accountId, b.accountId]]]];

    it("a previous call that turned accepted after the decision's probe is refused 409 conflict and left untouched", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const setup = s.role("setup");
      const first = await post(setup, v!, id);
      expect(first.statusCode).toBe(201);
      const callId = first.json<{ id: string }>().id;
      const [holder, poster] = [s.role("holder"), s.role("poster")];
      const gate = await s.hold(holder, callKeyExclusive(f!, v!));
      const replacing = await s.park(poster, () => post(poster, f!, id), holder);
      await suite.pool.query("UPDATE calls SET state = 'accepted', accepted_at = clock_timestamp() WHERE id = $1", [callId]);
      await gate.release();
      const reply = await replacing.promise;
      expect(reply.statusCode).toBe(409);
      expect(reply.json()).toMatchObject({ error: "conflict" });
      expect(await stateOf(callId)).toBe("accepted");
    });

    // The post-lock warm-up edge of POST (friendship NKU after the keys) must not couple an accept of the pair's ringing call to the
    // POST: accept only reads warm-up. Fixture: an age-warm pair whose edge is not persisted yet, so POST's warmUp writes it.
    it("an accept of the pair's ringing call completes while F's POST waits on the warm-up edge write", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const setup = s.role("setup");
      const first = await post(setup, v!, id);
      expect(first.statusCode).toBe(201);
      const callId = first.json<{ id: string }>().id;
      await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [id]);
      const [holder, poster, accepter] = [s.role("holder"), s.role("poster"), s.role("accepter")];
      const gate = await s.hold(holder, [["SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [id]]]);
      const replacing = await s.park(poster, () => post(poster, f!, id), holder);
      const verdict = await s.observe(accepter, poster, () =>
        s.send(accepter, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" }));
      await gate.release();
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(200);
      const reply = await replacing.promise;
      expect(reply.statusCode).toBe(409);
    });
  });

  describe("H-102a: creation holds C X and F's OFF is parked behind it", () => {
    it("the OFF commits after the call row exists, and the call stays live (an OFF never ends a call)", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const [creator, friend, holder] = [s.role("creator"), s.role("friend"), s.role("holder")];
      const gate = await s.hold(holder, [tableLock("calls")]);
      const creating = await s.park(creator, () => post(creator, v!, id), holder);
      // F's v3 OFF waits at C shared behind the creation's C exclusive.
      const off = await s.park(friend, () => s.send(friend, "PUT", `/v3/friendships/${id}/call-consent`, f,
        { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: ERA }), creator);
      await gate.release();
      const created = await creating.promise;
      expect(created.statusCode).toBe(201);
      expect((await off.promise).statusCode).toBeLessThan(300);
      expect(await stateOf(created.json<{ id: string }>().id)).toBe("ringing");
    });
  });
});
