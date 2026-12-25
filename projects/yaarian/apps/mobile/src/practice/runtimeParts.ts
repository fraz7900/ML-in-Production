/**
 * What the runtimes of both sides of a practice call need (T-041 S7 P6): inputs one after the other with a clock that
 * never goes back, timers by name, a limit for a request that has none, one snapshot for the screens, and which call is
 * "another one".
 */
import { ApiError } from "../api/errors";
import type { CallSnapshot } from "../calls/callTypes";
import { notify } from "../events/notify";
import { overlayShown } from "../viewmodel/callUi";
import type { CallSlotState } from "./askMachine";

export type Schedule = (run: () => void, delayMs: number) => () => void;

/** An input as it comes in, before the clock is put on it. */
export type Unstamped<I> = I extends { now: number } ? Omit<I, "now"> : never;

/** Inputs are taken one after the other, also those a step brings about itself. */
export function createInbox<I>(now: () => number, apply: (input: I, now: number) => void, settled: () => void) {
  const queue: I[] = [];
  let clock = 0;
  let working = false;
  let closed = false;
  return {
    /** The time of the inputs, for what starts outside of them. */
    stamp: (): number => (clock = Math.max(clock, now())),
    feed(input: I): void {
      if (closed) return;
      queue.push(input);
      if (working) return;
      working = true;
      for (let item = queue.shift(); item !== undefined && !closed; item = queue.shift()) {
        clock = Math.max(clock, now()); // never back
        apply(item, clock);
      }
      working = false;
      settled();
    },
    close(): void {
      closed = true;
      queue.length = 0;
    },
  };
}

export function createTimers(setTimer: Schedule) {
  const named = new Map<string, () => void>();
  const limits = new Set<() => void>();
  return {
    /** A timer set again replaces the one of the same name. */
    arm(name: string, delayMs: number, run: () => void): void {
      named.get(name)?.();
      named.set(name, setTimer(() => {
        named.delete(name);
        run();
      }, delayMs));
    },
    cancel(name: string): void {
      named.get(name)?.();
      named.delete(name);
    },
    /** Runs a request that has no limit of its own: after `limitMs` it is aborted and counts as no answer. */
    within<T>(limitMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const abort = new AbortController();
      return new Promise<T>((resolve, reject) => {
        const stop = setTimer(() => {
          limits.delete(stop);
          abort.abort();
          reject(new ApiError("network", 0));
        }, limitMs);
        limits.add(stop);
        const done = (): void => {
          stop();
          limits.delete(stop);
        };
        run(abort.signal).then(
          (value) => (done(), resolve(value)),
          (error: unknown) => (done(), reject(error)),
        );
      });
    },
    stopAll(): void {
      for (const stop of [...named.values(), ...limits]) stop();
      named.clear();
      limits.clear();
    },
  };
}

/** Tells the listeners when a snapshot differs in a value from the one before. */
export function createShown<T extends object>(first: T) {
  let shown = first;
  let listeners: readonly ((snapshot: T) => void)[] = [];
  return {
    get: (): T => shown,
    publish(next: T): void {
      if (JSON.stringify(next) === JSON.stringify(shown)) return;
      shown = next;
      notify(listeners, (listener) => listener(shown));
    },
    subscribe(listener: (snapshot: T) => void): () => void {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },
    clear(): void {
      listeners = [];
    },
  };
}

/** The phone's call apart from `ownCallId`, the one this side is joining right now. */
export function otherCallSlot(snapshot: CallSnapshot, ownCallId: string | null): CallSlotState {
  const own = ownCallId !== null && snapshot.callId === ownCallId;
  if (own || !overlayShown(snapshot)) return "free";
  return snapshot.phase === "incomingRinging" ? "ringing" : "talking";
}
