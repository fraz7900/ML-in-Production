/**
 * T-039 S4.2b: when a line is written. One report for the app's run, so that `n` goes on and `c` counts on.
 * The person's taps on the app's own call screen are seen by wrapping the controller's three actions here, in `dev/`:
 * each writes its line and then does what it did before. `src/` is not changed for it.
 */
import type { CallController } from "../src/calls/CallController";
import { createLineWriter, type LineFields } from "./harnessLine";

type CallSnapshot = ReturnType<CallController["snapshot"]>;
type EndedReason = NonNullable<CallSnapshot["endedReason"]>;

type Why = Extract<LineFields, { k: "phase" }>["why"];
type Phase = Extract<LineFields, { k: "phase" }>["p"];
type Tap = Extract<LineFields, { k: "tap" }>["b"];
type Reading = Extract<LineFields, { k: "reading" }>;
export type Sample = Omit<Reading, "k" | "c" | "s">;

const READING_MS = 5_000;

export function phaseOf(snapshot: CallSnapshot): Phase | null {
  switch (snapshot.phase) {
    case "idle":
      return null;
    case "outgoingStarting":
    case "outgoingRinging":
      return "calling";
    case "incomingRinging":
      return "ringing";
    case "ended":
      return "ended";
    default:
      // D-435: "connected" begins when the other person is in the room too.
      return snapshot.connected && snapshot.peerAbsence === null ? "connected" : "connecting";
  }
}

export function endedWhy(reason: EndedReason | null, endedHere: boolean): Why {
  if (reason === "expired" || reason === "ring_expired") return "missed";
  if (reason === "connection_error" || reason === "peerAbsent") return "lost";
  if (endedHere) return "local";
  return reason === "hangup" || reason === "ended" || reason === "cancelled" || reason === null ? "remote" : "refused";
}

export function createReport(write = createLineWriter(), now: () => number = () => performance.now()) {
  let c: number | null = null;
  const phase = (p: Phase, why: Why = null) => write({ k: "phase", p, c, why });
  const tap = (b: Tap) => write({ k: "tap", c, b });

  /** Returns the stop, which also gives the controller its own actions back. */
  const watch = (controller: CallController, read: () => Promise<Sample>): (() => void) => {
    const original = { accept: controller.accept, hangUp: controller.hangUp, blockPeer: controller.blockPeer };
    let gen: number | null = null;
    let last: Phase | null = null;
    let endedHere = false;
    let connectedAt: number | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    const reading = (call: number, since: number) => {
      const s = Math.floor((now() - since) / 1_000);
      void read().then((sample) => write({ k: "reading", c: call, s, ...sample }));
    };
    const stopTimer = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };

    const update = () => {
      const snapshot = controller.snapshot();
      const next = phaseOf(snapshot);
      if (next === null) return;
      if (snapshot.gen !== gen) {
        gen = snapshot.gen;
        c = (c ?? 0) + 1;
        last = null;
        endedHere = false;
        connectedAt = null;
        stopTimer();
      }
      if (next === last) return;
      last = next;
      phase(next, next === "ended" ? endedWhy(snapshot.endedReason, endedHere) : null);
      const call = c!;
      if (next === "connected" && connectedAt === null) {
        const since = now();
        connectedAt = since;
        timer = setInterval(() => phaseOf(controller.snapshot()) === "connected" && reading(call, since), READING_MS);
      }
      if (next === "ended" && connectedAt !== null) {
        stopTimer();
        reading(call, connectedAt); // once at the end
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

export type Report = ReturnType<typeof createReport>;

/** The app's run has one. */
export const report = createReport();
