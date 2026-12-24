/**
 * The asker's runtime (T-041 S7 P4a): it turns the effects of `askMachine.ts` into requests and timers, and every answer,
 * event and return of the network into an input, as the list in the head of that file says. It belongs to the session,
 * like the calls, and lives on when a screen is closed. "End", joining and sign-out come with P4a2. No line is logged here:
 * ids, names, keys and replies are nobody's to read.
 */
import type { AccountId } from "@yaarian/shared";

import type { BusEvent } from "../events/bus";
import type { ScopeOwned } from "../sync/sessionScope";
import { ASK_IDLE, next, type AskEffect, type AskInput, type AskState, type AskTimer, type CallSlotState, type Choice } from "./askMachine";
import { practiceFailure, type PracticeApi } from "./practiceApi";

export interface PracticeRuntimeDeps {
  api: PracticeApi;
  bus: { subscribe(listener: (event: BusEvent) => void): () => void };
  selfId: AccountId;
  now: () => number;
  setTimer: (run: () => void, delayMs: number) => () => void;
  /** `newRequestKey`: null when the source fails, and then nothing is sent. */
  newKey: () => string | null;
}

/** What a screen needs; the words are the screen's. */
export interface AskSnapshot {
  phase: AskState["phase"];
  to: AccountId | null;
  name: string | null;
  refusal: AskState["refusal"];
  offline: boolean;
  canRetry: boolean;
}

export interface PracticeRuntime extends ScopeOwned {
  /** False when nothing can be sent: no key, or the runtime is closed. */
  ask(choice: Choice): boolean;
  /** "Cancel" while sending, waiting or connecting. */
  cancel(): void;
  /** "Close" at an ending (`close` is the scope's, and ends the runtime). */
  dismiss(): void;
  cancelOpen(): void;
  retry(): void;
  snapshot(): AskSnapshot;
  subscribe(listener: (snapshot: AskSnapshot) => void): () => void;
  online(): void;
  foreground(): void;
  callSlot(slot: CallSlotState): void;
}

type Input = AskInput extends infer I ? (I extends AskInput ? Omit<I, "now"> : never) : never;

function view({ phase, attempt, refusal, offline }: AskState): AskSnapshot {
  const canRetry = phase === "notSent" || (phase === "refused" && refusal === "rate_limited");
  return { phase, to: attempt?.to ?? null, name: attempt?.name ?? null, refusal, offline, canRetry };
}

const same = (a: AskSnapshot, b: AskSnapshot): boolean => (Object.keys(a) as (keyof AskSnapshot)[]).every((key) => a[key] === b[key]);

export function createPracticeRuntime(deps: PracticeRuntimeDeps): PracticeRuntime {
  const { api } = deps;
  let state = ASK_IDLE(deps.selfId);
  let shown = view(state);
  let listeners: readonly ((snapshot: AskSnapshot) => void)[] = [];
  let clock = 0;
  let closed = false;
  const timers = new Map<AskTimer, () => void>();
  const queue: Input[] = [];
  let working = false;

  /** Inputs are taken one after the other, also those a step brings about itself. */
  function feed(input: Input): void {
    if (closed) return;
    queue.push(input);
    if (working) return;
    working = true;
    for (let item = queue.shift(); item !== undefined && !closed; item = queue.shift()) {
      clock = Math.max(clock, deps.now()); // never back
      const step = next(state, { ...item, now: clock } as AskInput);
      state = step.state;
      step.effects.forEach(run);
    }
    working = false;
    publish();
  }

  function publish(): void {
    const now = view(state);
    if (same(shown, now)) return;
    shown = now;
    for (const listener of listeners) listener(shown);
  }

  function arm(timer: AskTimer, delayMs: number): void {
    timers.get(timer)?.();
    timers.set(timer, deps.setTimer(() => {
      timers.delete(timer);
      feed({ type: "timer", timer });
    }, delayMs));
  }

  function run(effect: AskEffect): void {
    switch (effect.type) {
      case "post":
        void api.create(effect.body).then(
          (request) => feed({ type: "reply", of: "create", request }),
          (error: unknown) => feed({ type: "failed", of: "create", failure: practiceFailure(error) }),
        );
        return;
      case "readOne": {
        const { requestId, asked } = effect;
        void api.one(requestId).then(
          (request) => feed({ type: "reply", of: "read", asked, request }),
          (error: unknown) => feed({ type: "failed", of: "read", asked, requestId, failure: practiceFailure(error) }),
        );
        return;
      }
      case "readList": {
        const { asked } = effect;
        void api.list().then(
          (requests) => feed({ type: "list", asked, requests }),
          (error: unknown) => feed({ type: "failed", of: "list", asked, failure: practiceFailure(error) }),
        );
        return;
      }
      case "cancelRequest": {
        const { requestId } = effect;
        void api.act(requestId, "cancel").then(
          (request) => feed({ type: "reply", of: "cancel", request }),
          (error: unknown) => feed({ type: "failed", of: "cancel", requestId, failure: practiceFailure(error) }),
        );
        return;
      }
      case "setTimer":
        return arm(effect.timer, effect.delayMs);
      case "endCall":
      case "join":
        return; // P4a2
    }
  }

  const unsubscribe = deps.bus.subscribe((event) => {
    if (event.type === "talk.request.received" || event.type === "talk.request.updated") feed({ type: "event", request: event.request });
    if (event.type === "block.applied") feed({ type: "blocked", accountId: event.accountId });
  });

  const close = (): void => {
    if (closed) return;
    closed = true;
    unsubscribe();
    for (const stop of timers.values()) stop();
    timers.clear();
    queue.length = 0;
    state = ASK_IDLE(deps.selfId); // names and keys are forgotten with the session
    publish();
    listeners = [];
  };

  return {
    ask: (choice) => {
      const key = closed ? null : deps.newKey();
      if (key === null) return false;
      feed({ type: "ask", key, ...choice });
      return true;
    },
    cancel: () => feed({ type: "cancel" }),
    dismiss: () => feed({ type: "cancel" }),
    cancelOpen: () => feed({ type: "cancelOpen" }),
    retry: () => {
      const key = closed ? null : deps.newKey();
      if (key !== null) feed({ type: "retry", key });
    },
    snapshot: () => shown,
    subscribe: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },
    online: () => feed({ type: "online" }),
    foreground: () => feed({ type: "foreground" }),
    callSlot: (slot) => feed({ type: "callSlot", slot }),
    finish: () => {
      close();
      return Promise.resolve();
    },
    close,
  };
}
