// T-029 S4 round-1 fix pass (PR #160), F-T-029-1841 and F-T-029-1842: the mint's snapshot recheck compares seven fields and each one
// must matter; the join check's per-key budget hook must run before every statement of lockPairKeys that can wait.
// The pure compare is checked field by field; the integrated cases move ONE field while the probe is parked and expect the recheck
// to repeat the probe (two probes in all) and the mint to end 200 for the new room, never a token against the stale probe.
// Opus's isolating repro (pr160-opus-recheck.test.ts, provisioning field alone) is the first integrated case.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { PoolClient } from "pg";

import { lockPairKeys } from "./db.js";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { sameMintSnapshot, type MintSnapshot } from "./rooms/mint-snapshot.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const base: MintSnapshot = {
  caller: "a", callee: "b", state: "accepted", accept_session_digest: "d", provisioned_once: true,
  nonce: "n", sid: "s", provisioning: null, cleanup: false,
};

describe("F-T-029-1841: sameMintSnapshot compares every field that describes the probed generation", () => {
  const changed: Array<[string, Partial<MintSnapshot>]> = [
    ["state", { state: "ended" }], ["accept_session_digest", { accept_session_digest: "other" }],
    ["provisioned_once", { provisioned_once: false }], ["nonce", { nonce: "n2" }], ["sid", { sid: "s2" }],
    ["provisioning", { provisioning: "p" }], ["cleanup", { cleanup: true }],
  ];
  it("is true for an identical snapshot", () => { expect(sameMintSnapshot(base, { ...base })).toBe(true); });
  it.each(changed)("is false when only %s differs", (_field, patch) => { expect(sameMintSnapshot(base, { ...base, ...patch })).toBe(false); });
});

describe("F-T-029-1842: lockPairKeys runs the per-key budget hook before every statement that can wait", () => {
  const fake = (calls: string[]) => ({
    query: async (sql: string) => {
      calls.push(sql.startsWith("SELECT lock_seq") ? "seqs" : sql.replace(/\(.*/, ""));
      return { rows: sql.startsWith("SELECT lock_seq") ? [{ lock_seq: 1 }, { lock_seq: 2 }] : [] };
    },
  }) as unknown as PoolClient;
  it("calls the hook once before each of the two account keys and once before the pair key", async () => {
    const calls: string[] = [];
    await lockPairKeys(fake(calls), ["a", "b"], "shared", async () => { calls.push("hook"); });
    expect(calls).toEqual(["seqs", "hook", "SELECT pg_advisory_xact_lock_shared", "hook", "SELECT pg_advisory_xact_lock_shared",
      "hook", "SELECT pg_advisory_xact_lock_shared"]);
  });
  it("lets a hook that throws stop the acquisition before the next key", async () => {
    const calls: string[] = [];
    await expect(lockPairKeys(fake(calls), ["a", "b"], "shared", async () => { throw new Error("budget"); })).rejects.toThrow("budget");
    expect(calls).toEqual(["seqs"]);
  });
});

describe.skipIf(skipDbTests)("F-T-029-1841: the mint repeats its probe when one recheck field moves while the probe is parked", { timeout: 40_000 }, () => {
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

  async function minted() {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const created = await s.send(s.role("setup"), "POST", "/v1/calls", v, { friendshipId: id });
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    expect((await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/token`, f)).statusCode).toBe(200);
    return { f: f!, callId };
  }
  const retained = async (callId: string) => (await suite.pool.query<{ nonce: string | null; sid: string | null }>(
    "SELECT room_nonce AS nonce, room_sid AS sid FROM calls WHERE id = $1", [callId])).rows[0]!;

  // Mint while `move` changes the call during the parked probe; then check the reply and the number of probes.
  async function mintAcross(callId: string, f: { accountId: string }, move: () => Promise<void>) {
    const user = f as Parameters<PairLockScenario["send"]>[3];
    const before = stub.probes();
    const probing = stub.armProbe();
    const minting = s.start(() => s.send(s.role("friend"), "POST", `/v1/calls/${callId}/token`, user));
    await probing.entered;
    await move();
    probing.release();
    const reply = await minting.promise;
    return { reply, probes: stub.probes() - before };
  }

  it("provisioning alone (the pending attempt is replaced; nonce and SID are NULL)", async () => {
    const { f, callId } = await minted();
    await suite.pool.query("UPDATE calls SET room_nonce = NULL, room_sid = NULL WHERE id = $1", [callId]);
    await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_P1', 'repair', 'ambiguous')", [callId]);
    stub.rooms.set(callId, { nonce: "room_P1", sid: "RM_P1" });
    const { reply, probes } = await mintAcross(callId, f, async () => {
      await suite.pool.query("UPDATE room_provisioning SET nonce = 'room_P2' WHERE call_id = $1", [callId]);
      stub.rooms.set(callId, { nonce: "room_P2", sid: "RM_P2" });
    });
    expect([reply.statusCode, probes]).toEqual([200, 2]);
    expect((await retained(callId)).nonce).toBe("room_P2");
  });

  it("a pending attempt that appears with the retained nonce and SID unchanged", async () => {
    const { f, callId } = await minted();
    const { nonce, sid } = await retained(callId);
    const { reply, probes } = await mintAcross(callId, f, async () => {
      await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'repair', 'ambiguous')", [callId, nonce]);
    });
    expect(sid).toBeTruthy();
    expect([reply.statusCode, probes]).toEqual([200, 2]);
  });

  it("the nonce alone", async () => {
    const { f, callId } = await minted();
    const { sid } = await retained(callId);
    const { reply, probes } = await mintAcross(callId, f, async () => {
      await suite.pool.query("UPDATE calls SET room_nonce = 'room_only_nonce' WHERE id = $1", [callId]);
      stub.rooms.set(callId, { nonce: "room_only_nonce", sid: sid! });
    });
    expect([reply.statusCode, probes]).toEqual([200, 2]);
  });

  it("the SID alone", async () => {
    const { f, callId } = await minted();
    const { nonce } = await retained(callId);
    const { reply, probes } = await mintAcross(callId, f, async () => {
      await suite.pool.query("UPDATE calls SET room_sid = 'RM_only_sid' WHERE id = $1", [callId]);
      stub.rooms.set(callId, { nonce: nonce!, sid: "RM_only_sid" });
    });
    expect([reply.statusCode, probes]).toEqual([200, 2]);
  });

  // A queued cleanup fences the mint: the recheck sees the row (second attempt needs no probe) and the mint refuses with 503.
  it("a room_cleanup row that appears is refused with 503 internal and no token", async () => {
    const { f, callId } = await minted();
    const exp = (await suite.pool.query<{ exp: string | null }>("SELECT latest_token_exp_at::text AS exp FROM calls WHERE id = $1", [callId])).rows[0]!.exp;
    const { reply, probes } = await mintAcross(callId, f, async () => {
      await suite.pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [callId]);
    });
    expect([reply.statusCode, reply.json(), probes]).toEqual([503, { error: "internal" }, 1]);
    const after = (await suite.pool.query<{ exp: string | null }>("SELECT latest_token_exp_at::text AS exp FROM calls WHERE id = $1", [callId])).rows[0]!.exp;
    expect(after).toBe(exp);
  });
});
