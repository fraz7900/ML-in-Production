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
/** After a read has been out this long, another one goes beside it: a slow answer still counts. */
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
  /** Breaks off the reads that are out, or the pause before the next one, and reads again; null once the call is read. */
  again: (() => void) | null;
  /** Stops the 10 s of a busy phone. */
  stopBusy: (() => void) | null;
  abort: AbortController;
  timers: (() => void)[];
}

export function createAskJoiner(deps: AskJoinerDeps): Joiner {
  let current: Attempt | null = null;
  const endsOut = new Set<Promise<unknown>>();

  /** A ring that nobody here has taken: its own ended screen is still no call (F-T-041-2632). */
  let rang: string | null = null;

  const observe = (snapshot: CallSnapshot): void => {
    const { phase, callId, endedReason } = snapshot;
    if (phase === "incomingRinging") rang = callId;
    // Taken on another phone of mine counts as taken.
    else if (phase !== "ended" || callId !== rang || endedReason === "answeredElsewhere") rang = null;
    const slot = otherCallSlot(snapshot, current !== null && !current.done ? current.effect.callId : null);
    deps.report(slot === "talking" && rang !== null ? "ringing" : slot);
  };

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
    if (taken) {
      attempt.stopBusy?.(); // from here the runtime's 25 s watch the join (F-T-041-2606)
      return attempt.port.held();
    }
    attempt.held = false;
    // Another call holds the phone: again each second, for 10 s. A ring is never declined for this.
    if (!attempt.busy) {
      attempt.busy = true;
      deps.calls.refresh();
      attempt.stopBusy = after(attempt, BUSY_LIMIT_MS, () => giveUp(attempt, true));
    }
    after(attempt, BUSY_PAUSE_MS, () => handOver(attempt, call));
  }

  /** Reads the call until one answer counts: the first of any that are out. */
  function read(attempt: Attempt, stopLimit: () => void): void {
    const out = new Set<AbortController>();
    let tries = 0;
    let stopNext: () => void = () => undefined;
    /** What comes of a read that was broken off, or after the word, counts for nothing. */
    const drop = (): void => {
      for (const abort of out) abort.abort();
      out.clear();
    };
    const finish = (): void => {
      attempt.again = null;
      stopNext();
      stopLimit();
      drop();
    };
    const send = (): void => {
      stopNext(); // one timer at a time: the pause, or the wait for the next read beside this one
      stopNext = after(attempt, READ_TRY_MS, send);
      const abort = new AbortController();
      out.add(abort);
      void deps.read(attempt.effect.callId, abort.signal).then(
        ({ call }) => {
          if (attempt.done || !out.has(abort)) return;
          finish();
          handOver(attempt, call);
        },
        (error: unknown) => {
          if (attempt.done || !out.delete(abort)) return;
          const refused = error instanceof ApiError && (error.status === 403 || error.status === 404);
          if (!refused && out.size > 0) return; // another one is still out
          const pause = refused ? undefined : READ_PAUSES_MS[tries++];
          if (pause === undefined) return giveUp(attempt, !refused);
          stopNext();
          stopNext = after(attempt, pause, send);
        },
      );
    };
    attempt.abort.signal.addEventListener("abort", drop);
    attempt.again = () => {
      drop();
      send();
    };
    send();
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
      const attempt: Attempt = { effect, port, held: false, done: false, busy: false, again: null, stopBusy: null, abort: new AbortController(), timers: [] };
      current = attempt;
      observe(deps.calls.snapshot()); // from now on this call is not an "other" one
      read(attempt, after(attempt, READ_LIMIT_MS, () => giveUp(attempt, true)));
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
