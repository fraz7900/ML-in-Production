/** Review scratch: a repair TRIED for F-T-039-1241 and 1243, only `watch` differs from dev/harnessReport.ts. Not a proposal for the exact text. */
import type { CallController } from "../../../projects/yaarian/apps/mobile/src/calls/CallController";
import { createLineWriter } from "../../../projects/yaarian/apps/mobile/dev/harnessLine";
import { endedWhy, phaseOf, type Sample } from "../../../projects/yaarian/apps/mobile/dev/harnessReport";

export type { Sample };
type Phase = NonNullable<ReturnType<typeof phaseOf>>;

export function createReport(write = createLineWriter(), now: () => number = () => performance.now()) {
  let c: number | null = null;
  const phase = (p: Phase | "blocked", why: ReturnType<typeof endedWhy> = null) => write({ k: "phase", p, c, why });
  const tap = (b: "accept" | "end" | "block") => write({ k: "tap", c, b });

  const watch = (controller: CallController, read: () => Promise<Sample>): (() => void) => {
    const original = { accept: controller.accept, hangUp: controller.hangUp, blockPeer: controller.blockPeer };
    /** A call is open from its first phase to `ended`; the controller's `gen` changes at every step and says nothing here. */
    let open = false;
    let last: Phase | null = null;
    let endedHere = false;
    let connectedAt: number | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const reading = (call: number, since: number) => {
      const s = Math.floor((now() - since) / 1_000);
      void read().then((sample) => write({ k: "reading", c: call, s, ...sample }), () => undefined);
    };
    const stopTimer = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const update = () => {
      const next = phaseOf(controller.snapshot());
      if (next === null || (!open && next === "ended")) return;
      if (!open) {
        open = true;
        c = (c ?? 0) + 1;
        last = null;
        endedHere = false;
        connectedAt = null;
      }
      if (next === last || (connectedAt !== null && next === "connecting")) return; // D-435: a drop-out is no new phase
      last = next;
      phase(next, next === "ended" ? endedWhy(controller.snapshot().endedReason, endedHere) : null);
      const call = c!;
      if (next === "connected" && connectedAt === null) {
        const since = now();
        connectedAt = since;
        timer = setInterval(() => reading(call, since), 5_000);
      }
      if (next === "ended") {
        open = false;
        stopTimer();
        if (connectedAt !== null) reading(call, connectedAt);
      }
    };
    controller.accept = (at, callId) => {
      tap("accept");
      original.accept.call(controller, at, callId);
    };
    controller.hangUp = (at, callId) => {
      tap("end");
      endedHere = true;
      original.hangUp.call(controller, at, callId);
    };
    controller.blockPeer = async (peerId) => {
      tap("block");
      endedHere = true;
      const result = await original.blockPeer.call(controller, peerId);
      if (result === "ok") phase("blocked");
      return result;
    };
    const unsubscribe = controller.subscribe(update);
    update();
    return () => {
      unsubscribe();
      stopTimer();
      Object.assign(controller, original);
    };
  };
  return { phase, tap, watch };
}
