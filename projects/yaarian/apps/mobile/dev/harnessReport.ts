/**
 * T-039 S4.2b: when a line is written. One report for the app's run, so that `n` goes on and `c` counts on.
 * The person's taps on the app's own call screen are seen by wrapping the controller's three actions here, in `dev/`:
 * each writes its line and then does what it did before. `src/` is not changed for it.
 */
import type { CallController } from "../src/calls/CallController";
import type { CallRuntime } from "../src/calls/callRuntime";
import type { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { quietly } from "./callMemory";
import { createLineWriter, type LineFields } from "./harnessLine";

type CallSnapshot = ReturnType<CallController["snapshot"]>;
type EndedReason = NonNullable<CallSnapshot["endedReason"]>;

type Why = Extract<LineFields, { k: "phase" }>["why"];
type Phase = Extract<LineFields, { k: "phase" }>["p"];
type Tap = Extract<LineFields, { k: "tap" }>["b"];
type Reading = Extract<LineFields, { k: "reading" }>;
export type Sample = Omit<Reading, "k" | "c" | "s">;

const READING_MS = 5_000;
const UNREAD: Sample = { up: null, down: null, bytesUp: null, bytesDown: null, energy: null, mic: null };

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

export function createReport(writeLine = createLineWriter(), now: () => number = () => performance.now()) {
  let c: number | null = null;
  /** What the present call's lines have said: it belongs to the call, not to one mounted screen (F-T-039-1241). */
  const states = new WeakMap<CallController, { last: Phase | null; endedHere: boolean; connectedAt: number | null; noTap: boolean }>();
  // F-T-039-1381: no error of the report leaves it, so a tap always reaches the controller.
  const write = (fields: LineFields) => quietly(() => writeLine(fields));
  const phase = (p: Phase, why: Why = null) => write({ k: "phase", p, c, why });
  const tap = (b: Tap) => write({ k: "tap", c, b });

  /**
   * One for a session, from its start to its end, whether a screen is there or not (F-T-039-1545). Returns the stop,
   * which also gives the controller its own actions back; after it nothing late is written (F-T-039-1547).
   * `runtime`: so that the session's own teardown, which hangs up too, writes no tap (F-T-039-1265). `outbox`: it
   * hears of a Block that is confirmed late.
   */
  const watch = (controller: CallController, read: () => Promise<Sample>, runtime?: Pick<CallRuntime, "finish">, outbox?: Pick<SafetyOutbox, "onSent">): (() => void) => {
    const original = { accept: controller.accept, hangUp: controller.hangUp, blockPeer: controller.blockPeer };
    const finish = runtime?.finish;
    let closing = false;
    if (runtime !== undefined && finish !== undefined) {
      runtime.finish = () => {
        closing = true;
        return finish();
      };
    }
    const seen = states.get(controller) ?? { last: null, endedHere: false, connectedAt: null, noTap: false };
    states.set(controller, seen);
    let timer: ReturnType<typeof setInterval> | null = null;
    let stopped = false;
    /** The Block that waits for its confirmation: it belongs to the call in which it was tapped (F-T-039-1552). */
    let asked: { call: number | null; peer: string; told: boolean } | null = null;
    const blocked = (peer: string) => {
      if (stopped || asked === null || asked.told || asked.peer !== peer) return;
      asked = { ...asked, told: true };
      write({ k: "phase", p: "blocked", c: asked.call, why: null });
    };
    const unhear = outbox?.onSent((request) => {
      if (request.kind === "block") quietly(() => blocked(request.accountId));
    });

    /** `last`: the one taken at the end, which is written however late it comes. */
    const reading = (call: number, since: number, last = false) => {
      const s = Math.floor((now() - since) / 1_000);
      // F-T-039-1264: no error of a reading leaves the report; what cannot be read is null.
      let asked: Promise<Sample>;
      try {
        asked = read();
      } catch {
        asked = Promise.resolve(UNREAD);
      }
      void asked
        .catch(() => UNREAD)
        .then((sample) => {
          if (last || !stopped) write({ k: "reading", c: call, s, ...sample });
        });
    };
    const stopTimer = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    // Readings go on while the other person is gone for a moment: the bytes and the energy show it (D-435).
    const startTimer = (call: number, since: number) => {
      timer = setInterval(() => quietly(() => void (controller.snapshot().connected && reading(call, since))), READING_MS);
    };

    const update = () => {
      const snapshot = controller.snapshot();
      const next = phaseOf(snapshot);
      if (next === null) {
        seen.last = null;
        return;
      }
      // F-T-039-1261: a call is one from leaving idle or ended to its end; the controller's `gen` counts inner steps.
      if (next !== "ended" && (seen.last === null || seen.last === "ended")) {
        c = (c ?? 0) + 1;
        seen.endedHere = false;
        seen.connectedAt = null;
        stopTimer();
      }
      // F-T-039-1262 (D-435): once connected, a short drop of either side writes no new phase.
      if (next === seen.last || (next === "connecting" && seen.connectedAt !== null)) return;
      seen.last = next;
      phase(next, next === "ended" ? endedWhy(snapshot.endedReason, seen.endedHere) : null);
      const call = c!;
      if (next === "connected" && seen.connectedAt === null) {
        seen.connectedAt = now();
        startTimer(call, seen.connectedAt);
      }
      if (next === "ended" && seen.connectedAt !== null) {
        stopTimer();
        reading(call, seen.connectedAt, true); // once at the end
      }
    };
    const watched = () => quietly(update);

    controller.accept = (at, callId) => {
      tap("accept");
      original.accept.call(controller, at, callId);
    };
    controller.hangUp = (at, callId) => {
      if (!closing && !seen.noTap) tap("end");
      seen.noTap = false;
      seen.endedHere = true;
      original.hangUp.call(controller, at, callId);
    };
    controller.blockPeer = async (peerId) => {
      tap("block");
      seen.endedHere = true;
      if (asked === null || asked.peer !== peerId || asked.call !== c) asked = { call: c, peer: peerId, told: false };
      const result = await original.blockPeer.call(controller, peerId);
      if (result === "ok") blocked(peerId);
      return result;
    };
    const unsubscribe = controller.subscribe(watched);
    watched();
    return () => {
      stopped = true;
      unhear?.();
      unsubscribe();
      stopTimer();
      Object.assign(controller, original);
      if (runtime !== undefined && finish !== undefined) runtime.finish = finish;
    };
  };

  /** A screen that is gone ends the call itself, with the next `hangUp`: this phone's end, but no one's tap. */
  const endedByScreen = (controller: CallController) => {
    const seen = states.get(controller);
    if (seen === undefined) return;
    seen.noTap = true;
    if (seen.last !== "ended") seen.endedHere = true;
  };

  return { phase, tap, watch, endedByScreen };
}

export type Report = ReturnType<typeof createReport>;

/** The app's run has one. */
export const report = createReport();
