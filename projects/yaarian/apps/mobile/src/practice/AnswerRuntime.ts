/**
 * The runtime of the person who is asked (T-041 S7 P6a1): it turns the effects of `answerMachine.ts` into requests and
 * timers, and every answer, event and return of the network into an input, as the list in the head of that file says.
 * Joining is behind `AnswerJoiner` (P6a2). No line is logged here: ids, names and replies are nobody's to read.
 */
import type { AccountId, TalkRequest } from "@yaarian/shared";

import type { PracticeCallApi, PracticeCallView } from "../calls/callApi";
import type { BlockListener } from "../calls/CallController";
import type { BusEvent } from "../events/bus";
import { createBlockWatch } from "./blockWatch";
import { createAskerNames, type AskerNames, type ReadProfile } from "./askerNames";
import {
  ANSWER_IDLE, card, next, type AnswerEffect, type AnswerInput, type AnswerState, type CallSlotState,
} from "./answerMachine";
import type { Said } from "./answerYes";
import { practiceFailure, type PracticeApi } from "./practiceApi";
import { createInbox, createShown, createTimers, type Schedule, type Unstamped } from "./runtimeParts";

/** `accept`, `readCall` and `end` have no limit of their own (point 1 of the machine's list). */
const CALL_REQUEST_LIMIT_MS = 10_000;
/** The server ends a call that one person alone is in 30 s after the yes: an older "End" of ours is not needed. */
const SERVER_ENDS_AFTER_MS = 30_000;

export type AnswerJoin = Extract<AnswerEffect, { type: "join" }>;

/** What the joiner says back about one join. It reports the call slot itself, `talking` before `joined`. */
export interface AnswerPort {
  /** `joinPractice` returned true and no word has come: the controller has the join, and owes any "End". */
  held(): void;
  joined(): void;
  over(silent: boolean): void;
  /** `joinPractice` returned false. */
  refused(): void;
}

export interface AnswerJoiner {
  /** One try. `call` is the call as the accept read it. */
  join(effect: AnswerJoin, call: PracticeCallView["call"], port: AnswerPort): void;
  /** The wait for a busy phone has started. */
  busy(): void;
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
  /** The profile read for the name on a card. */
  readProfile: ReadProfile;
  /** The call controller's word of every Block tapped on this phone. */
  subscribeBlocks: (listener: BlockListener) => () => void;
}

/** What a screen needs; the words are the screen's. */
export interface AnswerSnapshot {
  card: TalkRequest | null;
  /** The asker on the card or on the text, null when there is neither. */
  name: string | null;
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
  /** The card's report and block panel opened or closed. */
  covered(covered: boolean): void;
  /** The asker's name kept for this request, null if there is none to give. */
  nameOf(requestId: string): string | null;
  /** A list the asker's side is about to ask for: what it brings is given back here. */
  listStarted(): (requests: readonly TalkRequest[]) => void;
  /** I asked this person while their request to me, maybe put away, is open. */
  askedAgain(request: TalkRequest): void;
  /** Sign-out, bounded by the scope's 5 s: declines nothing and ends what this session accepted and never joined. */
  finish(): Promise<void>;
  close(): void;
}

/** A card is drawn only once its asker's name is settled. */
function view(state: AnswerState, names: AskerNames): AnswerSnapshot {
  const next = card(state);
  const drawn = next !== null && names.handle(next.request.id) === undefined ? null : next;
  const { answering } = state.yes;
  const of = drawn?.request.id ?? answering?.requestId;
  return {
    card: drawn?.request ?? null,
    name: of === undefined ? null : names.shown(of),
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
  /** Those of them that nobody has joined or ended, and that the controller does not have. */
  const owed = new Set<string>();
  /** When this session first had each call, from the accept or from its first "End". */
  const hadSince = new Map<string, number>();
  /** The calls the server has reported as ended. */
  const reportedOver = new Set<string>();
  const young = (callId: string): boolean =>
    !reportedOver.has(callId) && deps.now() - (hadSince.get(callId) ?? deps.now()) < SERVER_ENDS_AFTER_MS;
  const had = (callId: string): void => void (hadSince.has(callId) || hadSince.set(callId, deps.now()));
  const accepting = new Map<string, { abort: AbortController; reply: Promise<PracticeCallView> }>();
  /** The "Ends" on their way, with their call. */
  const ending = new Map<Promise<unknown>, string>();
  const timers = createTimers(deps.setTimer);
  /** Signed out: nothing is shown any more, whatever still answers. */
  let done = false;
  const names = createAskerNames(deps.readProfile, timers.within, () => publish());
  const shown = createShown(view(state, names));
  function publish(): void {
    if (done) return;
    // Read when a request arrives, not when its card is drawn: the end of a call must not set off a profile read.
    for (const { request } of Object.values(state.known)) names.want(request);
    shown.publish(view(state, names));
  }
  const inbox = createInbox<Unstamped<AnswerInput>>(
    deps.now,
    (input, now) => {
      const step = next(state, { ...input, now } as AnswerInput);
      state = step.state;
      for (const effect of step.effects) run(effect, now);
    },
    publish,
  );
  const { feed } = inbox;
  const failed = (of: "accept" | "decline" | "read" | "readAfter" | "readCall" | "end", requestId: string) =>
    (error: unknown): void => feed({ type: "failed", of, requestId, failure: practiceFailure(error) });
  const limited = <T>(send: (signal: AbortSignal) => Promise<T>): Promise<T> => timers.within(CALL_REQUEST_LIMIT_MS, send);

  /** One side sends "End": the controller if it holds the join, else this one. Nothing is sent once closed. */
  function end(callId: string): Promise<unknown> {
    owed.delete(callId);
    if (closed) return Promise.resolve();
    had(callId);
    const sent = joiner.stop(callId) ?? limited((signal) => calls.end(callId, signal));
    ending.set(sent, callId);
    void sent.then(() => ending.delete(sent), (error: unknown) => {
      ending.delete(sent);
      // Without an answer the call may still be open: sign-out sends it once more (2394).
      const { kind } = practiceFailure(error);
      if (kind === "no_answer" || kind === "server") owed.add(callId);
    });
    return sent;
  }

  /** The accept is also broken off when the yes is given up while it is still wanted. */
  function accept(requestId: string): void {
    const abort = new AbortController();
    const reply = limited((signal) => {
      signal.addEventListener("abort", () => abort.abort());
      return calls.accept(requestId, abort.signal);
    });
    accepting.set(requestId, { abort, reply });
    void reply.then((view) => {
      accepting.delete(requestId);
      if (view.acceptedByThisSession === true && view.call.state === "accepted") {
        taken.set(requestId, view.call);
        owed.add(view.call.id);
        had(view.call.id);
      }
      feed({ type: "accepted", requestId, view });
    }, (error: unknown) => {
      accepting.delete(requestId);
      failed("accept", requestId)(error);
    });
  }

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
      case "readCard": {
        const { requestId } = effect;
        void api.one(requestId).then(
          (request) => feed({ type: "cardRead", request }),
          (error: unknown) => feed({ type: "cardFailed", requestId, failure: practiceFailure(error) }),
        );
        return;
      }
      case "readOne":
      case "readAfter": {
        const type = effect.type === "readOne" ? "read" : "readAfter";
        void api.one(effect.requestId).then((request) => feed({ type, request }), failed(type, effect.requestId));
        return;
      }
      case "accept":
        return accept(effect.requestId);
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
        void end(callId).then(() => feed({ type: "ended", requestId }), failed("end", requestId));
        return;
      }
      case "join": {
        const { requestId, callId } = effect;
        joiner.join(effect, taken.get(requestId)!, {
          held: () => void owed.delete(callId),
          joined: () => (owed.delete(callId), feed({ type: "joined", requestId })),
          over: (silent) => (owed.delete(callId), feed({ type: "joinOver", requestId, silent })),
          refused: () => feed({ type: "joinRefused", requestId }),
        });
        return;
      }
      case "setTimer": {
        const { timer, requestId, delayMs } = effect;
        if (timer === "slot") joiner.busy();
        timers.arm(`${timer}:${requestId}`, delayMs, () => {
          const { answering } = state.yes;
          if (timer === "limit" && answering?.requestId === requestId) accepting.get(requestId)?.abort.abort();
          feed({ type: "timer", timer, requestId });
        });
      }
    }
  }

  const blocks = createBlockWatch({
    blocked: (accountId) => feed({ type: "blocked", accountId }),
    failed: (accountId) => feed({ type: "blockFailed", accountId }),
  });
  const unsubscribeBlocks = deps.subscribeBlocks(blocks.tapped);
  const unsubscribe = deps.bus.subscribe((event) => {
    if (event.type === "talk.request.received" || event.type === "talk.request.updated") feed({ type: "event", request: event.request });
    if (event.type === "block.applied") blocks.applied(event.accountId);
    if (event.type === "call.ended") reportedOver.add(event.callId);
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
    covered: (covered) => feed({ type: "covered", covered }),
    nameOf: (requestId) => names.handle(requestId) ?? null,
    askedAgain: (request) => feed({ type: "askedAgain", request }),
    listStarted: () => {
      const startedAt = inbox.stamp();
      return (requests) => feed({ type: "list", requests, startedAt });
    },
    finish: () => {
      if (closed) return Promise.resolve();
      inbox.close(); // the machine hears nothing more: nothing is declined, read or joined
      done = true;
      shown.publish(view(ANSWER_IDLE(deps.selfId), names));
      const late = [...accepting.values()].map(({ reply }) => reply.then(({ call, acceptedByThisSession }) =>
        (acceptedByThisSession === true && call.state === "accepted" ? end(call.id) : undefined)));
      // What was on its way gets one more try after it has failed; what is sent here is sent once (F-T-041-2461).
      const onTheWay = new Set(ending.values());
      const running = [...ending.keys()];
      return Promise.allSettled([...[...owed].filter(young).map(end), ...running, ...late])
        .then(() => Promise.allSettled([...owed].filter((id) => onTheWay.has(id) && young(id)).map(end)))
        .then(() => undefined);
    },
    close: () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      unsubscribeBlocks();
      inbox.close();
      timers.stopAll();
      joiner.close();
      taken.clear();
      done = true;
      names.forget();
      state = ANSWER_IDLE(deps.selfId); // ids and names are forgotten with the session
      shown.publish(view(state, names));
      shown.clear();
    },
  };
}
