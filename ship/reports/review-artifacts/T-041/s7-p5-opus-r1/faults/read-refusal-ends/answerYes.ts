import type { AccountId } from "@yaarian/shared";

import type { PracticeCallView } from "../calls/callApi";
import { leave, leaveNext, type LeaveEffect, type LeaveInput, type Leavings, type LeaveStepName } from "./answerLeave";
import type { CallSlotState } from "./answerMachine";
import type { PracticeFailure } from "./practiceApi";

/** "Yes, start the call" (rule 3): the repeats, the table of answers and the one join. A part of `answerMachine`. */

const ANSWER_LIMIT_MS = 10_000;
const PAUSES_MS = [1_000, 2_000, 4_000] as const;
const SLOT_WAIT_MS = 10_000;

/** What is told after a yes that brought no call. The words come with the screens. */
export type Said = "no_longer_open" | "no_call" | "practice_off" | "email_not_confirmed" | "setup_failed";

export interface Answering {
  requestId: string;
  from: AccountId;
  /** `sending` the yes, `reading` after a 409, `joining` the call, or a text is up. */
  step: "sending" | "reading" | "joining" | "said";
  text: Said | null;
  /** A request is on its way. */
  posting: boolean;
  pauses: number;
  /** The yes has been sent once more after a reply that could not be read. */
  repeated: boolean;
  callId: string | null;
  joinSent: boolean;
}

export interface YesState {
  answering: Answering | null;
  /** The request whose card came back because this person is in another call. */
  inCall: string | null;
  /** Yeses walked away from or given up, not yet cleaned up. */
  leaving: Leavings;
}

export const YES_IDLE: YesState = { answering: null, inCall: null, leaving: {} };

export type YesInput = { now: number } & (
  | { type: "yes"; requestId: string; from: AccountId }
  | { type: "joined" | "joinRefused" | "close" | "cancel"; requestId: string }
  | { type: "callSlot"; slot: CallSlotState }
  | LeaveInput
);

export type YesEffect =
  | LeaveEffect
  | { type: "accept"; requestId: string }
  | { type: "join"; requestId: string; callId: string; from: AccountId }
  | { type: "setTimer"; timer: "limit" | "retry" | "slot"; requestId: string; delayMs: number };

export interface YesStep {
  state: YesState;
  effects: readonly YesEffect[];
  /** This request is never a card again. */
  over?: string;
  /** To be cleaned up from here on. */
  give?: { requestId: string; step: LeaveStepName; callId?: string | null };
}

const to = (state: YesState, ...effects: YesEffect[]): YesStep => ({ state, effects });
const timer = (name: "limit" | "retry" | "slot", requestId: string, delayMs: number): YesEffect =>
  ({ type: "setTimer", timer: name, requestId, delayMs });
const set = (state: YesState, answering: Answering, ...effects: YesEffect[]): YesStep => to({ ...state, answering }, ...effects);
const send = (answering: Answering): YesEffect =>
  ({ type: answering.step === "reading" ? "readOne" : "accept", requestId: answering.requestId });

function say(state: YesState, answering: Answering, text: Said): YesStep {
  return { ...set(state, { ...answering, step: "said", text, posting: false }), over: answering.requestId };
}

/** "Could not be set up": there may be a call or an open request behind it, so it is cleaned up. */
function giveUp(state: YesState, answering: Answering, step: LeaveStepName = "decline"): YesStep {
  const { requestId, callId } = answering;
  return { ...say(state, answering, "setup_failed"), give: { requestId, step, callId } };
}

/** After no answer or a 5xx. With the pauses used up, the limit timer ends it. */
function later(state: YesState, answering: Answering): YesStep {
  const pause = PAUSES_MS[answering.pauses];
  const waiting = { ...answering, posting: false, pauses: answering.pauses + 1 };
  return set(state, waiting, ...(pause === undefined ? [] : [timer("retry", answering.requestId, pause)]));
}

/** Only while no other call is in the way; else it waits for `free`, up to 10 s. */
function tryJoin(state: YesState, answering: Answering, slot: CallSlotState): YesStep {
  const { requestId, from } = answering;
  if (slot !== "free") return set(state, { ...answering, joinSent: false }, timer("slot", requestId, SLOT_WAIT_MS));
  return set(state, { ...answering, joinSent: true }, { type: "join", requestId, callId: answering.callId!, from });
}

function acceptFailed(state: YesState, answering: Answering, failure: PracticeFailure): YesStep {
  switch (failure.kind) {
    case "no_answer":
    case "server":
      return later(state, answering);
    case "unreadable":
      // The call may exist: the same yes gives the same call back.
      if (answering.repeated) return giveUp(state, answering);
      return set(state, { ...answering, repeated: true }, send(answering));
    case "conflict": {
      const reading: Answering = { ...answering, step: "reading", pauses: 0 };
      return set(state, reading, send(reading));
    }
    case "not_found":
      return say(state, answering, "no_longer_open");
    case "refused": {
      if (failure.word === "not_available") return say(state, answering, "no_call");
      const { word } = failure;
      return say(state, answering, word === "practice_off" || word === "email_not_confirmed" ? word : "setup_failed");
    }
    case "rate_limited":
    case "failed":
      return giveUp(state, answering);
  }
}

/** "Cancel", also by a block: the screen closes at once and the reply that is on its way is waited for. */
function cancel(state: YesState, answering: Answering): YesStep {
  const { step, posting, requestId, callId } = answering;
  if (step === "said") return to(state);
  const from: LeaveStepName = step === "joining" ? "end" : step === "sending" && posting ? "await" : "decline";
  return { state: { ...state, answering: null }, effects: [], over: requestId, give: { requestId, step: from, callId } };
}

function accepted(state: YesState, answering: Answering, view: PracticeCallView, slot: CallSlotState): YesStep {
  const over = answering.requestId;
  // Another phone of mine has the call: no text, no join, and it is never ended from here.
  if (view.acceptedByThisSession !== true) return { state: { ...state, answering: null }, effects: [], over };
  return { ...tryJoin(state, { ...answering, step: "joining", posting: false, callId: view.call.id }, slot), over };
}

function onTimer(state: YesState, answering: Answering, name: "limit" | "retry" | "slot"): YesStep {
  const { step, posting, joinSent } = answering;
  const open = step === "sending" || step === "reading";
  if (name === "limit") return open ? giveUp(state, answering) : to(state);
  if (name === "retry") return open && !posting ? set(state, { ...answering, posting: true }, send(answering)) : to(state);
  if (step !== "joining" || joinSent) return to(state);
  // The call was taken here and never joined: it is ended, and the other call is not touched.
  return giveUp(state, answering, "end");
}

function answerNext(state: YesState, input: YesInput, slot: CallSlotState): YesStep {
  const { answering } = state;
  // A second yes cannot come: the machine takes one only for a drawn card, and none is drawn while one is answered.
  if (input.type === "yes") {
    const { requestId, from } = input;
    const sending: Answering = { requestId, from, step: "sending", text: null, posting: true, pauses: 0, repeated: false,
      callId: null, joinSent: false };
    return to({ ...state, answering: sending, inCall: null }, send(sending), timer("limit", requestId, ANSWER_LIMIT_MS));
  }
  if (answering === null || input.type === "online") return to(state);
  if (input.type === "callSlot") {
    if (answering.step !== "joining" || (input.slot === "free") === answering.joinSent) return to(state);
    return tryJoin(state, answering, input.slot);
  }
  if ((input.type === "read" ? input.request.id : input.requestId) !== answering.requestId) return to(state);
  const { step, posting, requestId } = answering;
  switch (input.type) {
    case "accepted":
      return step === "sending" && posting ? accepted(state, answering, input.view, slot) : to(state);
    case "failed":
      if (input.of === "accept") return step === "sending" && posting ? acceptFailed(state, answering, input.failure) : to(state);
      if (step !== "reading") return to(state);
      return ["not_found", "rate_limited", "failed", "unreadable"].includes(input.failure.kind) ? say(state, answering, "no_longer_open") : later(state, answering);
    case "read":
      if (step !== "reading") return to(state);
      if (input.request.status !== "pending") return say(state, answering, "no_longer_open");
      return to({ ...state, answering: null, inCall: requestId });
    case "timer":
      return input.timer === "leave" ? to(state) : onTimer(state, answering, input.timer);
    case "cancel":
      return cancel(state, answering);
    case "callRead":
    case "declined":
    case "ended":
      return to(state);
    case "joinRefused":
      return step === "joining" ? set(state, { ...answering, joinSent: false }, timer("slot", requestId, SLOT_WAIT_MS)) : to(state);
    case "joined":
      return step === "joining" ? to({ ...state, answering: null }) : to(state);
    case "close":
      return step === "said" ? to({ ...state, answering: null }) : to(state);
  }
}

export function yesNext(state: YesState, input: YesInput, slot: CallSlotState): YesStep {
  // What is being cleaned up hears its own replies first, then the yes in front.
  const isLeaveInput = !["yes", "joined", "joinRefused", "close", "cancel", "callSlot"].includes(input.type);
  const left = isLeaveInput ? leaveNext(state.leaving, input as LeaveInput) : { leaving: state.leaving, effects: [] };
  const front = answerNext({ ...state, leaving: left.leaving }, input, slot);
  const given = front.give;
  const more = given === undefined
    ? { leaving: front.state.leaving, effects: [] }
    : leave(front.state.leaving, given.requestId, given.step, given.callId);
  return {
    state: { ...front.state, leaving: more.leaving },
    effects: [...left.effects, ...front.effects, ...more.effects],
    ...(front.over === undefined ? {} : { over: front.over }),
  };
}
