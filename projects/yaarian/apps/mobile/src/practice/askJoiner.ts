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
import type { CallSlotState } from "./askMachine";
import type { AskJoiner, JoinEffect, JoinPort } from "./PracticeRuntime";
import { otherCallSlot } from "./runtimeParts";

const READ_PAUSES_MS = [1_000, 2_000, 4_000] as const;
const READ_LIMIT_MS = 8_000;
/** A read that hangs this long is broken off and sent again. */
const READ_TRY_MS = 3_000;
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
  /** Breaks off the read that is out, or the pause before the next one, and reads again; null once the call is read. */
  again: (() => void) | null;
  abort: AbortController;
  timers: (() => void)[];
}

export function createAskJoiner(deps: AskJoinerDeps): Joiner {
  let current: Attempt | null = null;
  const endsOut = new Set<Promise<unknown>>();

  const observe = (snapshot: CallSnapshot): void =>
    deps.report(otherCallSlot(snapshot, current !== null && !current.done ? current.effect.callId : null));

  const after = (attempt: Attempt, delayMs: number, run: () => void): (() => void) => {
    const cancel = deps.setTimer(() => (attempt.done ? undefined : run()), delayMs);
    attempt.timers.push(cancel);
    return cancel;
  };

  function settle(attempt: Attempt): void {
    attempt.done = true;
    for (const cancel of attempt.timers) cancel();
    attempt.abort.abort();
    if (current === attempt) current = null; // the name and the ids are forgotten (F-T-041-2367)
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
    if (ownEnd) {
      const sent: Promise<unknown> = deps.end(attempt.effect.callId).catch(() => undefined).then(() => endsOut.delete(sent));
      endsOut.add(sent);
    }
    say(attempt, { silent: false });
  }

  function handOver(attempt: Attempt, call: PracticeCallView["call"]): void {
    const { requestId, to, name } = attempt.effect;
    // The controller tells its listeners before it returns: a "Cancel" from there must find it holding the join.
    attempt.held = true;
    const taken = deps.calls.joinPractice({
      call,
      request: { id: requestId, requester: deps.selfId, recipient: to },
      peerName: name === "" ? null : name,
      onConnected: () => say(attempt, "joined"),
      onOver: (silent) => say(attempt, { silent }),
    });
    if (attempt.done) return; // a word came before the return, or the call was read as ended
    if (taken) return attempt.port.held();
    attempt.held = false;
    // Another call holds the phone: again each second, for 10 s. A ring is never declined for this.
    if (!attempt.busy) {
      attempt.busy = true;
      deps.calls.refresh();
      after(attempt, BUSY_LIMIT_MS, () => giveUp(attempt, true));
    }
    after(attempt, BUSY_PAUSE_MS, () => handOver(attempt, call));
  }

  /** One try at reading the call. A hang or the network's return replaces it without using up a pause. */
  function read(attempt: Attempt, tries: number, stopLimit: () => void): void {
    const abort = new AbortController();
    const breakOff = (): void => abort.abort();
    attempt.abort.signal.addEventListener("abort", breakOff);
    let over = false;
    /** True once: what comes of this try later counts for nothing. */
    const finish = (): boolean => {
      if (over || attempt.done) return false;
      over = true;
      attempt.again = null;
      stopHang();
      attempt.abort.signal.removeEventListener("abort", breakOff);
      return true;
    };
    const retry = (): void => {
      if (!finish()) return;
      abort.abort();
      read(attempt, tries, stopLimit);
    };
    const stopHang = after(attempt, READ_TRY_MS, retry);
    attempt.again = retry;
    void deps.read(attempt.effect.callId, abort.signal).then(
      ({ call }) => {
        if (!finish()) return;
        stopLimit();
        handOver(attempt, call);
      },
      (error: unknown) => {
        if (!finish()) return;
        const refused = error instanceof ApiError && (error.status === 403 || error.status === 404);
        const pause = READ_PAUSES_MS[tries];
        if (refused || pause === undefined) return giveUp(attempt, !refused);
        const next = (): void => {
          stopPause();
          attempt.again = null;
          read(attempt, tries + 1, stopLimit);
        };
        const stopPause = after(attempt, pause, next);
        attempt.again = next;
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
      const attempt: Attempt = { effect, port, held: false, done: false, busy: false, again: null, abort: new AbortController(), timers: [] };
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
    online: () => current?.again?.(),
    ends: () => Promise.all(endsOut),
    close: () => {
      if (current !== null) settle(current);
      unsubscribe();
    },
  };
}
