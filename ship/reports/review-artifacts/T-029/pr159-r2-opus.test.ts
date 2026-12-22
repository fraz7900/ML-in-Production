// PR #159 (T-029 S3b) Opus round-2 repro. Copy to projects/yaarian/services/backend/src/ and run alone:
//   npx vitest run src/pr159-r2-opus.test.ts
// F-T-029-1881: under the locks POST refuses a mismatched probe with 409 conflict BEFORE the re-read decision, so a refusal that
// became true during the wait (here the callee's receiving_off) is reported as a retryable conflict; main replies receiving_off.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

function gatedMedia() {
  const rooms = new Map<string, { nonce: string; sid: string }>();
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
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => {
      const held = gate;
      gate = undefined;
      if (held) { held.enter(); await held.released; }
      return false;
    },
    close: async (id) => { rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  return { media, arm, releaseAll: () => releases.forEach((r) => r()) };
}

describe.skipIf(skipDbTests)("PR #159 Opus round-2 repros", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  let m: ReturnType<typeof gatedMedia>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { m = gatedMedia(); s = new PairLockScenario(suite, {}, m.media); });
  afterEach(async () => { m.releaseAll(); await s.finish(); });

  it("1881 a refusal that became true during the probe wins over the probe-mismatch conflict (main's reply)", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
    expect(created.statusCode).toBe(201);
    const x = created.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${x}/actions`, f, { callId: x, action: "accept" })).statusCode).toBe(200);
    const poster = s.role("poster");
    const probing = m.arm();
    const pending = s.start(() => s.send(poster, "POST", "/v1/calls", f, { friendshipId: id }));
    await probing.entered;
    expect((await s.send(setup, "POST", `/v1/calls/${x}/actions`, v, { callId: x, action: "end" })).statusCode).toBe(200);
    expect((await s.send(setup, "PUT", "/v1/me/call-settings", v, { receiveCalls: false, quietHours: null })).statusCode).toBe(200);
    probing.release();
    const reply = await pending.promise;
    expect([reply.statusCode, reply.json().error]).toEqual([409, "receiving_off"]);
  });
});
