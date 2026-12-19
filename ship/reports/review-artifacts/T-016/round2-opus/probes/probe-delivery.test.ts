import { newOpaqueId, type StandardPushPayload, type VoipPushPayload } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { Delivery } from "./delivery.js";

// Round-2 Opus probes (T-016 at 0be9a1b): F-T-016-3 / F-T-016-4 / F-T-016-10 edges.
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const friendRequest: StandardPushPayload = { kind: "friend.request.received" };
const ringing = async (): Promise<VoipPushPayload> => ({
  kind: "call.ringing", callId: newOpaqueId("call"), friendshipId: newOpaqueId("fshp"),
  callerHandle: "caller_one", ringExpiresAt: new Date(Date.now() + 60_000).toISOString(),
});
const log = (record: object) => { process.stdout.write(`PROBE ${JSON.stringify(record)}\n`); };

describe("PROBE delivery", () => {
  it.each([20, 49, 60, 100, 250])("PROBE-D abort-honouring provider settling %i ms after abort: next push to same recipient", async (settleMs) => {
    const delivered: string[] = [];
    let calls = 0;
    const dropped = vi.fn();
    const delivery = new Delivery({
      standard(account, _payload, signal) {
        calls++;
        if (calls === 1) {
          return new Promise<void>((_resolve, reject) => {
            signal.addEventListener("abort", () => setTimeout(() => reject(new Error("aborted")), settleMs), { once: true });
          });
        }
        delivered.push(account);
      },
      voip() {},
    }, dropped);
    delivery.standard("recipient", friendRequest);
    delivery.standard("recipient", friendRequest);
    await sleep(1_500 + settleMs + 500);
    log({ probe: "D", settleMs, secondDelivered: delivered.length === 1, dropWarnings: dropped.mock.calls.length });
  }, 10_000);

  it("PROBE-D2 four hung (abort-ignoring) chat pushes starve an unrelated VoIP ring under the shared budget", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const rang: string[] = [];
    const dropped = vi.fn();
    const delivery = new Delivery({ standard: () => hold, voip(account) { rang.push(account); } }, dropped);
    for (let i = 0; i < 4; i++) delivery.standard(`chat-${i}`, { kind: "chat.message", friendshipId: newOpaqueId("fshp") });
    await sleep(1_700);
    delivery.voip("unrelated-callee", ringing);
    await sleep(300);
    log({ probe: "D2", unrelatedRingDelivered: rang.includes("unrelated-callee"), dropWarnings: dropped.mock.calls.length });
    release();
  }, 10_000);
});
