/**
 * The asker's runtime (T-041 S7 P4a): it turns the effects of `askMachine.ts` into requests and timers, and every answer,
 * event and return of the network into an input, as the list in the head of that file says. It belongs to the session,
 * like the calls, and lives on when a screen is closed. Joining is behind `AskJoiner` (P4b). No line is logged here:
 * ids, names, keys and replies are nobody's to read.
 */
import type { AccountId, TalkRequest } from "@yaarian/shared";

import type { BusEvent } from "../events/bus";
import type { ScopeOwned } from "../sync/sessionScope";
import { ASK_IDLE, isEnding, next, takesAsk, type AskEffect, type AskInput, type AskState, type AskTimer, type CallSlotState, type Choice } from "./askMachine";
import { practiceFailure, type PracticeApi } from "./practiceApi";
import { createInbox, createShown, createTimers, type Unstamped } from "./runtimeParts";

/** An "End" without an answer counts as ended after this long. */
const END_ANSWER_LIMIT_MS = 10_000;
/** A request of which nothing is known after this long is said to be not sent (F-T-041-2609). */
const UNSURE_WAIT_MS = 20_000;

export type JoinEffect = Extract<AskEffect, { type: "join" }>;

/** What the joiner says back about one join. */
export interface JoinPort {
  /** `joinPractice` returned true: the controller holds the join, and the machine's net of 25 s starts now. */
  held(): void;
  joined(): void;
  over(silent: boolean): void;
}

export interface AskJoiner {
  /** Tries to join, within limits of its own, and says `joined` or `over` once. */
  join(effect: JoinEffect, port: JoinPort): void;
  /** Stops a join still being tried. The promise of the controller's "End" if it holds the join, else null. */
  stop(callId: string): Promise<unknown> | null;
  /** The network is back: a read that hangs is sent again. */
  online(): void;
  /** Settles when no "End" of the joiner's own is without an answer. */
  ends(): Promise<unknown>;
  close(): void;
}

export interface PracticeRuntimeDeps {
  api: PracticeApi;
  endCall: (callId: string, signal: AbortSignal) => Promise<unknown>;
  bus: { subscribe(listener: (event: BusEvent) => void): () => void };
  selfId: AccountId;
  now: () => number;
  setTimer: (run: () => void, delayMs: number) => () => void;
  /** `newRequestKey`: null when the source fails, and then nothing is sent. */
  newKey: () => string | null;
  joiner: AskJoiner;
  /** The asked person's side: it draws this card again if it was put away. */
  askedTheirs?: (request: TalkRequest) => void;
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
  /** False when the tap is not taken: a request is under way, there is no key, or the session is ending. */
  ask(choice: Choice): boolean;
  /** "Cancel" while sending, waiting or connecting. */
  cancel(): void;
  /** "Close" at an ending, and nothing anywhere else (`close` is the scope's, and ends the runtime). */
  dismiss(): void;
  cancelOpen(): void;
  retry(): void;
  snapshot(): AskSnapshot;
  subscribe(listener: (snapshot: AskSnapshot) => void): () => void;
  online(): void;
  foreground(): void;
  callSlot(slot: CallSlotState): void;
}

type Input = Unstamped<AskInput>;

function view({ phase, attempt, refusal, offline }: AskState): AskSnapshot {
  const canRetry = phase === "notSent" || (phase === "refused" && refusal === "rate_limited");
  return { phase, to: attempt?.to ?? null, name: attempt?.name ?? null, refusal, offline, canRetry };
}

export function createPracticeRuntime(deps: PracticeRuntimeDeps): PracticeRuntime {
  const { api, joiner } = deps;
  let state = ASK_IDLE(deps.selfId);
  const shown = createShown(view(state));
  let closed = false;
  let signingOut = false;
  let signedOut: (() => void) | null = null;
  /** The call whose join the controller holds. */
  let held: string | null = null;
  /** The delay of the machine's net, kept until the controller holds the join. */
  let netDelayMs = 0;
  const timers = createTimers(deps.setTimer);

  const inbox = createInbox<Input>(
    deps.now,
    (input, now) => {
      const step = next(state, { ...input, now } as AskInput);
      // Counted from each new doubt, whatever its reads do: a list that hangs is no answer either.
      if (step.state.phase === "unsure" && state.phase !== "unsure") arm("unsure", UNSURE_WAIT_MS);
      state = step.state;
      step.effects.forEach(run);
    },
    () => {
      shown.publish(view(state));
      if (state.leaving === null) signedOut?.();
    },
  );
  const { feed } = inbox;

  function arm(timer: AskTimer, delayMs: number): void {
    timers.arm(timer, delayMs, () => feed({ type: "timer", timer }));
  }

  /** Any answer or failure of "End" counts as ended, and so does none for 10 s. */
  function awaitEnd(callId: string): void {
    const ended = (): void => feed({ type: "ended", callId });
    // One side sends "End": the controller if it holds the join, else this one.
    void timers.within(END_ANSWER_LIMIT_MS, (signal) => joiner.stop(callId) ?? deps.endCall(callId, signal)).then(ended, ended);
  }

  const port = (callId: string): JoinPort => ({
    held: () => {
      if (closed) return;
      held = callId;
      arm("join", netDelayMs);
    },
    joined: () => feed({ type: "joined", callId }),
    over: (silent) => feed({ type: "joinOver", callId, silent }),
  });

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
      case "askedTheirs":
        return deps.askedTheirs?.(effect.request);
      case "endCall":
        return awaitEnd(effect.callId);
      case "join":
        timers.cancel("join"); // the net of the join before this one (F-T-041-2355)
        held = null;
        return joiner.join(effect, port(effect.callId));
      case "setTimer":
        if (effect.timer === "join") netDelayMs = effect.delayMs;
        else arm(effect.timer, effect.delayMs);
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
    inbox.close();
    timers.stopAll();
    joiner.close();
    state = ASK_IDLE(deps.selfId); // names and keys are forgotten with the session
    shown.publish(view(state));
    shown.clear();
    signedOut?.();
  };
  const tap = (input: Input): void => {
    if (!signingOut) feed(input);
  };

  return {
    ask: (choice) => {
      const key = signingOut || closed || !takesAsk(state.phase) ? null : deps.newKey();
      if (key === null) return false;
      feed({ type: "ask", key, ...choice });
      return true;
    },
    cancel: () => tap({ type: "cancel" }),
    // A late yes may have turned the ending into a join since "Close" was drawn: that is not to be cancelled.
    dismiss: () => (isEnding(state.phase) ? tap({ type: "cancel" }) : undefined),
    cancelOpen: () => tap({ type: "cancelOpen" }),
    retry: () => {
      const key = signingOut || closed ? null : deps.newKey();
      if (key !== null) feed({ type: "retry", key });
    },
    snapshot: shown.get,
    subscribe: shown.subscribe,
    online: () => {
      joiner.online();
      feed({ type: "online" });
    },
    foreground: () => feed({ type: "foreground" }),
    callSlot: (slot) => feed({ type: "callSlot", slot }),
    // Sign-out, bounded by the scope's 5 s: "Cancel", then wait until nothing is left behind. A join the controller
    // holds is ended by the calls' own sign-out.
    finish: () => {
      if (closed) return Promise.resolve();
      signingOut = true;
      if (!(state.phase === "joining" && state.request?.callId === held)) feed({ type: "cancel" });
      const left = new Promise<void>((resolve) => {
        signedOut = resolve;
        if (state.leaving === null) resolve();
      });
      return left.then(() => joiner.ends()).then(() => undefined);
    },
    close,
  };
}
