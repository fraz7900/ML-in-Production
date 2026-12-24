/**
 * The join of the asker's call (T-041 S7 P4b): read the call, hand it to the call controller, and give the runtime
 * exactly one word. Before the controller holds it: at most 8 s of reading and 10 s of waiting for a busy phone, both
 * inside the 30 s in which the server wants both in the call. It also says what `callSlot` means: other calls only.
 */
import type { AccountId } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import type { PracticeCallView } from "../calls/callApi";
import type { CallController } from "../calls/CallController";
import type { CallSnapshot } from "../calls/callTypes";
import type { BusEvent } from "../events/bus";
import { overlayShown } from "../viewmodel/callUi";
import type { CallSlotState } from "./askMachine";
import type { AskJoiner, JoinEffect, JoinPort } from "./PracticeRuntime";

const READ_PAUSES_MS = [1_000, 2_000, 4_000] as const;
const READ_LIMIT_MS = 8_000;
const BUSY_PAUSE_MS = 1_000;
const BUSY_LIMIT_MS = 10_000;

export interface AskJoinerDeps {
  calls: Pick<CallController, "joinPractice" | "refresh" | "snapshot">;
  read: (callId: string, signal: AbortSignal) => Promise<PracticeCallView>;
  end: (callId: string) => Promise<unknown>;
  /** The controller stops a join it holds, sends its "End", and settles with that answer. */
  takeBack: (callId: string) => Promise<unknown>;
  bus: { subscribe(listener: (event: BusEvent) => void): () => void };
  selfId: AccountId;
  setTimer: (run: () => void, delayMs: number) => () => void;
  report: (slot: CallSlotState) => void;
}

export interface Joiner extends AskJoiner {
  /** Every change of the call slot comes in here. */
  observe(snapshot: CallSnapshot): void;
}

interface Attempt {
  effect: JoinEffect;
  port: JoinPort;
  held: boolean;
  /** A word was said, or the join was stopped: nothing more happens for it. */
  done: boolean;
  busy: boolean;
  abort: AbortController;
  timers: (() => void)[];
}

export function createAskJoiner(deps: AskJoinerDeps): Joiner {
  let current: Attempt | null = null;

  const slotOf = (snapshot: CallSnapshot): CallSlotState => {
    const own = current !== null && !current.done && snapshot.callId === current.effect.callId;
    if (own || !overlayShown(snapshot)) return "free";
    return snapshot.phase === "incomingRinging" ? "ringing" : "talking";
  };
  const observe = (snapshot: CallSnapshot): void => deps.report(slotOf(snapshot));

  const after = (attempt: Attempt, delayMs: number, run: () => void): (() => void) => {
    const cancel = deps.setTimer(() => (attempt.done ? undefined : run()), delayMs);
    attempt.timers.push(cancel);
    return cancel;
  };

  function settle(attempt: Attempt): void {
    attempt.done = true;
    for (const cancel of attempt.timers) cancel();
    attempt.abort.abort();
  }

  /** The one word. The slot is told first: what was this call a moment ago counts as a call from now on. */
  function say(attempt: Attempt, word: "joined" | { silent: boolean }): void {
    if (attempt.done) return;
    settle(attempt);
    observe(deps.calls.snapshot());
    if (word === "joined") attempt.port.joined();
    else attempt.port.over(word.silent);
  }

  /** The join ends before the controller has it. `ownEnd` is false when the server has ended the call already. */
  function giveUp(attempt: Attempt, ownEnd: boolean): void {
    if (attempt.done) return;
    if (ownEnd) void deps.end(attempt.effect.callId).catch(() => undefined);
    say(attempt, { silent: false });
  }

  function handOver(attempt: Attempt, call: PracticeCallView["call"]): void {
    const { requestId, to, name } = attempt.effect;
    const taken = deps.calls.joinPractice({
      call,
      request: { id: requestId, requester: deps.selfId, recipient: to },
      peerName: name === "" ? null : name,
      onConnected: () => say(attempt, "joined"),
      onOver: (silent) => say(attempt, { silent }),
    });
    if (attempt.done) return; // a word came before the return, or the call was read as ended
    if (taken) {
      attempt.held = true;
      attempt.port.held();
      return;
    }
    // Another call holds the phone: again each second, for 10 s. A ring is never declined for this.
    if (!attempt.busy) {
      attempt.busy = true;
      deps.calls.refresh();
      after(attempt, BUSY_LIMIT_MS, () => giveUp(attempt, true));
    }
    after(attempt, BUSY_PAUSE_MS, () => handOver(attempt, call));
  }

  function read(attempt: Attempt, tries: number, stopLimit: () => void): void {
    void deps.read(attempt.effect.callId, attempt.abort.signal).then(
      ({ call }) => {
        if (attempt.done) return;
        stopLimit();
        handOver(attempt, call);
      },
      (error: unknown) => {
        if (attempt.done) return;
        const refused = error instanceof ApiError && (error.status === 403 || error.status === 404);
        const pause = READ_PAUSES_MS[tries];
        if (refused || pause === undefined) return giveUp(attempt, !refused);
        after(attempt, pause, () => read(attempt, tries + 1, stopLimit));
      },
    );
  }

  // Ended while this phone has not handed it over yet: no "End" of its own.
  const unsubscribe = deps.bus.subscribe((event) => {
    const attempt = current;
    if (attempt !== null && !attempt.held && event.type === "call.ended" && event.callId === attempt.effect.callId) giveUp(attempt, false);
  });

  return {
    observe,
    join: (effect, port) => {
      if (current !== null) settle(current);
      const attempt: Attempt = { effect, port, held: false, done: false, busy: false, abort: new AbortController(), timers: [] };
      current = attempt;
      observe(deps.calls.snapshot()); // from now on this call is not an "other" one
      read(attempt, 0, after(attempt, READ_LIMIT_MS, () => giveUp(attempt, true)));
    },
    stop: (callId) => {
      const attempt = current;
      if (attempt === null || attempt.done || attempt.effect.callId !== callId) return null;
      settle(attempt);
      return attempt.held ? deps.takeBack(callId) : null;
    },
    close: () => {
      if (current !== null) settle(current);
      unsubscribe();
    },
  };
}
