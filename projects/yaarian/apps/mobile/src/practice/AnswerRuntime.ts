/**
 * The runtime of the person who is asked (T-041 S7 P6a1): it turns the effects of `answerMachine.ts` into requests and
 * timers, and every answer, event and return of the network into an input, as the list in the head of that file says.
 * Joining is behind `AnswerJoiner` (P6a2). No line is logged here: ids, names and replies are nobody's to read.
 */
import type { AccountId, TalkRequest } from "@yaarian/shared";

import type { PracticeCallApi, PracticeCallView } from "../calls/callApi";
import type { BusEvent } from "../events/bus";
import {
  ANSWER_IDLE, card, next, type AnswerEffect, type AnswerInput, type AnswerState, type CallSlotState,
} from "./answerMachine";
import type { Said } from "./answerYes";
import { practiceFailure, type PracticeApi } from "./practiceApi";
import { createInbox, createShown, createTimers, type Schedule, type Unstamped } from "./runtimeParts";

/** `accept`, `readCall` and `end` have no limit of their own (point 1 of the machine's list). */
const CALL_REQUEST_LIMIT_MS = 10_000;

export type AnswerJoin = Extract<AnswerEffect, { type: "join" }>;

/** What the joiner says back about one join. It reports the call slot itself, `talking` before `joined`. */
export interface AnswerPort {
  joined(): void;
  over(silent: boolean): void;
  /** `joinPractice` returned false. */
  refused(): void;
}

export interface AnswerJoiner {
  /** One try. `call` is the call as the accept read it. */
  join(effect: AnswerJoin, call: PracticeCallView["call"], port: AnswerPort): void;
  /** The promise of the controller's "End" if it holds the join of this call, else null. */
  stop(callId: string): Promise<unknown> | null;
  close(): void;
}

export interface AnswerRuntimeDeps {
  api: PracticeApi;
  calls: PracticeCallApi;
  bus: { subscribe(listener: (event: BusEvent) => void): () => void };
  selfId: AccountId;
  now: () => number;
  setTimer: Schedule;
  joiner: AnswerJoiner;
}

/** What a screen needs; the words are the screen's. */
export interface AnswerSnapshot {
  card: TalkRequest | null;
  /** How many wait behind the card. */
  more: number;
  /** No yes is possible during another call: say so on the card. */
  inCall: boolean;
  /** The request whose yes runs or whose text is up: `close` takes it. */
  answering: string | null;
  connecting: boolean;
  text: Said | null;
}

export interface AnswerRuntime {
  yes(requestId: string): void;
  notNow(requestId: string): void;
  /** "Cancel" while connecting. */
  cancel(): void;
  /** "Close" at a text. */
  dismiss(requestId: string): void;
  snapshot(): AnswerSnapshot;
  subscribe(listener: (snapshot: AnswerSnapshot) => void): () => void;
  online(): void;
  foreground(): void;
  callSlot(slot: CallSlotState): void;
  close(): void;
}

function view(state: AnswerState): AnswerSnapshot {
  const drawn = card(state);
  const { answering } = state.yes;
  return {
    card: drawn?.request ?? null,
    more: drawn?.more ?? 0,
    inCall: drawn?.inCall ?? false,
    answering: answering?.requestId ?? null,
    connecting: answering !== null && answering.step !== "said",
    text: answering?.text ?? null,
  };
}

export function createAnswerRuntime(deps: AnswerRuntimeDeps): AnswerRuntime {
  const { api, calls, joiner } = deps;
  let state = ANSWER_IDLE(deps.selfId);
  let closed = false;
  /** The calls the accept gave this session, by request. */
  const taken = new Map<string, PracticeCallView["call"]>();
  const shown = createShown(view(state));
  const timers = createTimers(deps.setTimer);
  const inbox = createInbox<Unstamped<AnswerInput>>(
    deps.now,
    (input, now) => {
      const step = next(state, { ...input, now } as AnswerInput);
      state = step.state;
      for (const effect of step.effects) run(effect, now);
    },
    () => shown.publish(view(state)),
  );
  const { feed } = inbox;
  const failed = (of: "accept" | "decline" | "read" | "readAfter" | "readCall" | "end", requestId: string) =>
    (error: unknown): void => feed({ type: "failed", of, requestId, failure: practiceFailure(error) });
  const limited = <T>(send: (signal: AbortSignal) => Promise<T>): Promise<T> => timers.within(CALL_REQUEST_LIMIT_MS, send);

  function run(effect: AnswerEffect, now: number): void {
    switch (effect.type) {
      case "readList":
        // A list that fails is read again at the next socket open or foreground.
        void api.list().then((requests) => feed({ type: "list", requests, startedAt: now }), () => undefined);
        return;
      case "decline": {
        const { requestId } = effect;
        void api.act(requestId, "decline").then(() => feed({ type: "declined", requestId }), failed("decline", requestId));
        return;
      }
      case "readOne":
      case "readAfter": {
        const type = effect.type === "readOne" ? "read" : "readAfter";
        void api.one(effect.requestId).then((request) => feed({ type, request }), failed(type, effect.requestId));
        return;
      }
      case "accept": {
        const { requestId } = effect;
        void limited((signal) => calls.accept(requestId, signal)).then((reply) => {
          if (reply.acceptedByThisSession === true) taken.set(requestId, reply.call);
          feed({ type: "accepted", requestId, view: reply });
        }, failed("accept", requestId));
        return;
      }
      case "readCall": {
        const { requestId, callId } = effect;
        void limited((signal) => calls.get(callId, signal)).then(
          (reply) => feed({ type: "callRead", requestId, view: reply }),
          failed("readCall", requestId),
        );
        return;
      }
      case "end": {
        const { requestId, callId } = effect;
        // One side sends "End": the controller if it holds the join, else this one.
        void (joiner.stop(callId) ?? limited((signal) => calls.end(callId, signal))).then(
          () => feed({ type: "ended", requestId }),
          failed("end", requestId),
        );
        return;
      }
      case "join": {
        const { requestId } = effect;
        joiner.join(effect, taken.get(requestId)!, {
          joined: () => feed({ type: "joined", requestId }),
          over: (silent) => feed({ type: "joinOver", requestId, silent }),
          refused: () => feed({ type: "joinRefused", requestId }),
        });
        return;
      }
      case "setTimer": {
        const { timer, requestId, delayMs } = effect;
        timers.arm(`${timer}:${requestId}`, delayMs, () => feed({ type: "timer", timer, requestId }));
      }
    }
  }

  const unsubscribe = deps.bus.subscribe((event) => {
    if (event.type === "talk.request.received" || event.type === "talk.request.updated") feed({ type: "event", request: event.request });
    if (event.type === "block.applied") feed({ type: "blocked", accountId: event.accountId });
  });
  feed({ type: "start" });

  return {
    yes: (requestId) => feed({ type: "yes", requestId }),
    notNow: (requestId) => feed({ type: "notNow", requestId }),
    cancel: () => {
      const requestId = state.yes.answering?.requestId;
      if (requestId !== undefined) feed({ type: "cancel", requestId });
    },
    dismiss: (requestId) => feed({ type: "close", requestId }),
    snapshot: shown.get,
    subscribe: shown.subscribe,
    online: () => feed({ type: "online" }),
    foreground: () => feed({ type: "foreground" }),
    callSlot: (slot) => feed({ type: "callSlot", slot }),
    close: () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      inbox.close();
      timers.stopAll();
      joiner.close();
      taken.clear();
      state = ANSWER_IDLE(deps.selfId); // ids are forgotten with the session
      shown.publish(view(state));
      shown.clear();
    },
  };
}
