// PR #158 (T-029 S3a) Opus round-1 repro for F-T-029-1661: a runtime test that pins scope item 1 (lockCall takes no account
// FOR UPDATE). Copy into projects/yaarian/services/backend/src/ and run it alone:
//   npx vitest run src/pr158-opus-item1-no-account-fu.test.ts
// Head deed9da: passes. With lockCall reverted to main's lockAccounts (A S, P S, account FOR UPDATE): fails ("coupled"),
// because V's block of F takes FOR KEY SHARE on F's account row (lockMembership), which conflicts with the FOR UPDATE that
// F's parked G-F mint holds on F's account row. H-2044 as committed (a v3 GET, which reads no account row lock) stays green
// on both, so no committed runtime test fails when item 1 is reverted.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

function parkedProbeMedia() {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  let gate: { enter: () => void; released: Promise<void> } | undefined;
  let release = () => undefined as void;
  const arm = () => {
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => { enter = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    gate = { enter, released };
    return entered;
  };
  const media: Media = {
    probe: async (id) => {
      const held = gate;
      gate = undefined;
      if (held) { held.enter(); await held.released; }
      return rooms.get(id) ?? null;
    },
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => true,
    close: async (id) => { rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  return { media, arm, release: () => release() };
}

let suite: Suite;
let s: PairLockScenario;
let m: ReturnType<typeof parkedProbeMedia>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
afterAll(async () => { await suite?.close(); }, 15_000);
beforeEach(() => { m = parkedProbeMedia(); s = new PairLockScenario(suite, {}, m.media); });
afterEach(async () => { m.release(); await s.finish(); });

it.skipIf(skipDbTests)("item 1: V's block of F completes while F's G-F mint is parked under lockCall", async () => {
  const [g, f, v] = await s.users(3);
  const gf = await s.callEnabled(g!, f!);
  await s.callEnabled(f!, v!);
  const setup = s.role("setup");
  const created = await s.send(setup, "POST", "/v1/calls", g, { friendshipId: gf });
  expect(created.statusCode).toBe(201);
  const callId = created.json<{ id: string }>().id;
  expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
  const [friend, viewer] = [s.role("friend"), s.role("viewer")];
  const probing = m.arm();
  s.start(() => s.send(friend, "POST", `/v1/calls/${callId}/token`, f));
  await probing;
  const verdict = await s.observe(viewer, friend, () => s.send(viewer, "POST", "/v1/blocks", v, { accountId: f!.accountId }));
  expect(verdict.kind).toBe("completed");
  if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
}, 40_000);
