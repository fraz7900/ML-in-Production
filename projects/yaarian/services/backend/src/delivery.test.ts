import { newOpaqueId, type StandardPushPayload, type VoipPushPayload } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { Delivery, Gate, type Push } from "./delivery.js";

// Unit tests for the provider-call bookkeeping in `Delivery` (no database).
// T-016 fix pass 1: F-T-016-3, F-T-016-4 and F-T-016-10.

const PUSH_TIMEOUT_MS = 1_500;
const SETTLE_MS = 400;

function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const friendRequest: StandardPushPayload = { kind: "friend.request.received" };
const ringing = async (): Promise<VoipPushPayload> => ({
  kind: "call.ringing", callId: newOpaqueId("call"), friendshipId: newOpaqueId("fshp"),
  callerHandle: "caller_one", ringExpiresAt: new Date(Date.now() + 60_000).toISOString(),
});

// An adapter settles some time after the abort, as a real HTTP client does while it tears the request down.
type AbortStyle = "rejects" | "resolves" | "rejects-late" | "resolves-late";
const LATE_SETTLE_MS = 20;
function abortHonouring(style: AbortStyle) {
  return (_account: string, _payload: unknown, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const settle = () => (style.startsWith("rejects") ? reject(new Error("aborted")) : resolve());
    signal.addEventListener("abort", () => {
      if (style.endsWith("late")) setTimeout(settle, LATE_SETTLE_MS);
      else settle();
    }, { once: true });
  });
}

describe("provider call budget (T-016 fix pass 1)", () => {
  it("F-T-016-10: shares one outstanding-provider budget across standard and VoIP pushes until promises settle", async () => {
    const hold = latch();
    let outstanding = 0;
    let peak = 0;
    const ignoresAbort = async () => {
      outstanding++;
      peak = Math.max(peak, outstanding);
      try { await hold.promise; } finally { outstanding--; }
    };
    const dropped = vi.fn();
    const delivery = new Delivery({ standard: ignoresAbort, voip: ignoresAbort } satisfies Push, dropped);
    for (let i = 0; i < 4; i++) delivery.standard(`standard-${i}`, friendRequest);
    await sleep(PUSH_TIMEOUT_MS + SETTLE_MS);
    for (let i = 0; i < 4; i++) delivery.voip(`voip-${i}`, ringing);
    await sleep(SETTLE_MS);
    try {
      expect(peak).toBe(4);
      expect(outstanding).toBe(4);
    } finally {
      hold.resolve();
    }
    // Once the provider promises settle, the budget is free again.
    await sleep(SETTLE_MS);
    const delivered: string[] = [];
    const later = new Delivery({ standard: async (account) => { delivered.push(account); }, voip() {} });
    later.standard("fresh", friendRequest);
    await expect.poll(() => delivered).toEqual(["fresh"]);
  }, 10_000);

  it.each<AbortStyle>(["rejects", "resolves", "rejects-late", "resolves-late"])(
    "F-T-016-3: an abort-honouring provider that %s on timeout does not drop the next push to the same recipient",
    async (style) => {
      const delivered: string[] = [];
      let calls = 0;
      const dropped = vi.fn();
      const delivery = new Delivery({
        standard(account, payload, signal) {
          calls++;
          if (calls === 1) return abortHonouring(style)(account, payload, signal);
          delivered.push(account);
        },
        voip() {},
      }, dropped);
      delivery.standard("recipient", friendRequest);
      delivery.standard("recipient", friendRequest);
      await expect.poll(() => delivered, { timeout: PUSH_TIMEOUT_MS + 1_500 }).toEqual(["recipient"]);
      // Only the timeout itself is reported.
      expect(dropped).toHaveBeenCalledTimes(1);
    }, 10_000);

  it("F-T-016-3: a stalled chat push does not drop the next incoming-call VoIP push for that recipient", async () => {
    const delivered: string[] = [];
    const dropped = vi.fn();
    const delivery = new Delivery({
      standard: abortHonouring("rejects-late"),
      voip(account) { delivered.push(account); },
    }, dropped);
    delivery.standard("callee", { kind: "chat.message", friendshipId: newOpaqueId("fshp") });
    delivery.voip("callee", ringing);
    await expect.poll(() => delivered, { timeout: PUSH_TIMEOUT_MS + 1_500 }).toEqual(["callee"]);
    expect(dropped).toHaveBeenCalledTimes(1);
  }, 10_000);

  it.each(["standard", "voip"] as const)(
    "F-T-016-4: conformance, repeated %s timeouts from an abort-honouring provider never stop later pushes",
    async (kind) => {
      const reached: string[] = [];
      const dropped = vi.fn();
      const hang = abortHonouring("rejects-late");
      const hangFor = new Set<string>();
      const provider = (account: string, payload: unknown, signal: AbortSignal) => {
        reached.push(account);
        return hangFor.has(account) ? hang(account, payload, signal) : undefined;
      };
      const delivery = new Delivery({ standard: provider, voip: provider }, dropped);
      const rounds = 6;
      for (let i = 0; i < rounds; i++) hangFor.add(`recipient-${i}`);
      // Distinct recipients so the per-recipient order cannot hide a leaked budget slot.
      const push = (account: string) => kind === "standard"
        ? delivery.standard(account, friendRequest)
        : delivery.voip(account, ringing);
      for (let i = 0; i < rounds; i++) push(`recipient-${i}`);
      await expect.poll(() => dropped.mock.calls.length, { timeout: 2 * PUSH_TIMEOUT_MS + 2_000 }).toBe(rounds);
      push("healthy");
      await expect.poll(() => reached.includes("healthy"), { timeout: 1_000 }).toBe(true);
      expect(reached.slice(0, rounds)).toEqual(Array.from({ length: rounds }, (_, i) => `recipient-${i}`));
      // One warning per timeout; nothing was dropped for lack of budget.
      expect(dropped).toHaveBeenCalledTimes(rounds);
    }, 15_000);
});

describe("socket authorization gate (T-016 fix pass 1, F-T-016-9)", () => {
  it("never runs more than its limit at once and still completes every task", async () => {
    const gate = new Gate(4);
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await Promise.all(Array.from({ length: 12 }, (_, index) => gate.run(async () => {
      active++;
      peak = Math.max(peak, active);
      await sleep(10);
      active--;
      done.push(index);
    })));
    expect(peak).toBe(4);
    expect(done).toHaveLength(12);
  });

  it("releases a slot when a task throws", async () => {
    const gate = new Gate(1);
    await expect(gate.run(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(gate.run(async () => "next")).resolves.toBe("next");
  });
});
