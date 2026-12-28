// PR #159 (T-029 S3b) Opus round-1 review repros. Copy to projects/yaarian/services/backend/src/ and run alone:
//   npx vitest run src/pr159-opus.test.ts
// Both tests passed at 23b048f. Each must FAIL on its mutant below:
//   1801: restore lockAccounts (account FOR UPDATE) on the report route: the replacing POST then waits behind the parked report
//         (re-named by S5c: POST takes no account row lock, so its old mutant, dropping POST's share, no longer exists).
//   1802: make `probeMatches` always true (no recheck that the previous call is still the probed one) -> 201 and Y ended.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

function gatedMedia() {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  let gate: { enter: () => void; released: Promise<void> } | undefined;
  const releases: Array<() => void> = [];
  let answer = false;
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
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => {
      const held = gate;
      gate = undefined;
      if (held) { held.enter(); await held.released; }
      return answer;
    },
    close: async (id) => { rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  return { media, arm, setOccupied: (value: boolean) => { answer = value; }, releaseAll: () => releases.forEach((r) => r()) };
}

describe.skipIf(skipDbTests)("PR #159 Opus repros", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  let m: ReturnType<typeof gatedMedia>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { m = gatedMedia(); s = new PairLockScenario(suite, {}, m.media); });
  afterEach(async () => { m.releaseAll(); await s.finish(); });

  const stateOf = async (callId: string) =>
    (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId])).rows[0]?.state;
  async function accepted(caller: User, callee: User, id: string) {
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", caller, { friendshipId: id });
    expect(created.statusCode).toBe(201);
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, callee, { callId, action: "accept" })).statusCode).toBe(200);
    return callId;
  }

  // F-T-029-1801: before S5a a legacy report (account FOR UPDATE, then the reports.call_id foreign key on the previous call) could
  // cycle with a replacing POST: POST held the previous call FU and its calls INSERT foreign key waited on the report's account FU,
  // while the report's call_id foreign key waited on POST's call FU: 40P01. S5a removed that report; S5c removed POST's share.
  it("1801 a report of the previous call and F's replacing POST both complete (no 40P01)", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const previous = await accepted(v!, f!, id);
    m.setOccupied(false);
    const [holder, reporter, poster] = [s.role("holder"), s.role("reporter"), s.role("poster")];
    const gate = await s.hold(holder, ["LOCK TABLE reports IN SHARE MODE"]);
    const report = await s.park(reporter, () => s.send(reporter, "POST", "/v1/reports", v,
      { targetAccountId: f!.accountId, category: "other", context: "call", callId: previous }), holder);
    // S5a (D-155 item 2, a schedule change): the report takes no account FOR UPDATE and its call_id foreign key is on call_refs, so
    // it neither holds the account rows POST needs nor waits on the call row POST holds: POST completes while the report is parked.
    const replacing = s.start(() => s.send(poster, "POST", "/v1/calls", f, { friendshipId: id }));
    await s.until("the replacing POST completes while the report is parked", async () => replacing.done);
    await gate.release();
    const [reported, replaced] = [await report.promise, await replacing.promise];
    expect([reported.statusCode, replaced.statusCode]).toEqual([204, 201]);
    expect(await stateOf(previous)).toBe("ended");
  });

  // F-T-029-1802: the probe answered for call X; X ended and the pair's next call Y was accepted before POST took its locks. The
  // decision must not end Y on X's `occupied` answer.
  it("1802 a POST whose probed call was replaced by a newer accepted call refuses 409 and leaves the newer call accepted", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const x = await accepted(v!, f!, id);
    m.setOccupied(false);
    const poster = s.role("poster");
    const probing = m.arm();
    const replacing = s.start(() => s.send(poster, "POST", "/v1/calls", f, { friendshipId: id }));
    await probing.entered;
    const setup = s.role("setup");
    expect((await s.send(setup, "POST", `/v1/calls/${x}/actions`, v, { callId: x, action: "end" })).statusCode).toBe(200);
    const y = await accepted(v!, f!, id);
    probing.release();
    const reply = await replacing.promise;
    expect(reply.statusCode).toBe(409);
    expect(reply.json()).toMatchObject({ error: "conflict" });
    expect(await stateOf(y)).toBe("accepted");
  });
});
