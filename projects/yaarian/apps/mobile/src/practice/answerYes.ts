import type { AccountId } from "@yaarian/shared";

import type { PracticeCallView } from "../calls/callApi";
import { leave, leaveNext, type LeaveEffect, type LeaveInput, type Leavings, type LeaveStepName } from "./answerLeave";
import type { CallSlotState } from "./answerMachine";
import type { PracticeFailure } from "./practiceApi";

/** "Yes, start the call" (rule 3): the repeats, the table of answers and the one join. A part of `answerMachine`. */

const ANSWER_LIMIT_MS = 10_000;
const PAUSES_MS = [1_000, 2_000, 4_000] as const;
const SLOT_WAIT_MS = 10_000;
/** A join that has brought neither `joined` nor `joinOver` after this long is given up. */
const JOIN_NET_MS = 25_000;
/** Between a refused join and the next, so that a refusal that repeats cannot go round without the clock moving. */
const REJOIN_PAUSE_MS = 1_000;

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
  /** A join is out and was not refused. */
  joinSent: boolean;
  /** A join was refused less than the pause ago. */
  paused: boolean;
  /** The one 10 s for the slot: not yet started, running, or used up. */
  slotWait: "none" | "running" | "over";
}

type YesTimer = "limit" | "retry" | "slot" | "net" | "rejoin";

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
  /**
   * `joinRefused`: the join returned false. After true exactly one of `joined` (connected) and `joinOver` (finished
   * without connecting, any "End" already sent by the call controller) follows. `silent`: it finished because of a
   * block or my own "End call", so no text is told.
   */
  | { type: "joined" | "joinRefused" | "close" | "cancel"; requestId: string }
  | { type: "joinOver"; requestId: string; silent: boolean }
  /** The machine's own "Cancel" for a block. */
  | { type: "blockCancel"; requestId: string }
  | { type: "timer"; timer: "net" | "rejoin"; requestId: string }
  | { type: "callSlot"; slot: CallSlotState }
  | LeaveInput
);

export type YesEffect =
  | LeaveEffect
  | { type: "accept"; requestId: string }
  | { type: "join"; requestId: string; callId: string; from: AccountId }
  | { type: "setTimer"; timer: YesTimer; requestId: string; delayMs: number };

export interface YesStep {
  state: YesState;
  effects: readonly YesEffect[];
  /** This request is never a card again. */
  over?: string;
  /** To be cleaned up from here on. */
  give?: { requestId: string; step: LeaveStepName; callId?: string | null };
}

const to = (state: YesState, ...effects: YesEffect[]): YesStep => ({ state, effects });
const timer = (name: YesTimer, requestId: string, delayMs: number): YesEffect =>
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

/** Waits for the slot: 10 s once for the whole yes, however often the slot changes or a join is refused. */
function waitForSlot(state: YesState, answering: Answering): YesStep {
  // The call was taken here and never joined: it is ended, and the other call is not touched.
  if (answering.slotWait === "over") return giveUp(state, answering, "end");
  const start = answering.slotWait === "none" ? [timer("slot", answering.requestId, SLOT_WAIT_MS)] : [];
  return set(state, { ...answering, joinSent: false, slotWait: "running" }, ...start);
}

/** Only while no other call is in the way. */
function tryJoin(state: YesState, answering: Answering, slot: CallSlotState): YesStep {
  const { requestId, from } = answering;
  if (slot !== "free") return waitForSlot(state, answering);
  return set(state, { ...answering, joinSent: true }, { type: "join", requestId, callId: answering.callId!, from },
    timer("net", requestId, JOIN_NET_MS));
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

/** A read after a 409 has nothing left to find out once the request is known to be over. */
export function overWhileReading(state: YesState): YesState {
  return say(state, state.answering!, "no_longer_open").state;
}

/** "Cancel", also by a block: the screen closes at once and the reply that is on its way is waited for. */
function cancel(state: YesState, answering: Answering, byBlock: boolean): YesStep {
  const { step, posting, joinSent, requestId, callId } = answering;
  if (step === "said") return to(state);
  const gone: YesStep = { state: { ...state, answering: null }, effects: [], over: requestId };
  // With a join out, a block reaches the call controller too, and the "End" is its to send.
  if (byBlock && step === "joining" && joinSent) return gone;
  const from: LeaveStepName = step === "joining" ? "end" : step === "sending" && posting ? "await" : "decline";
  return { ...gone, give: { requestId, step: from, callId } };
}

function accepted(state: YesState, answering: Answering, view: PracticeCallView, slot: CallSlotState): YesStep {
  const over = answering.requestId;
  // The server leaves the marker out, or false, only when the call is already over (another phone gets 409): nothing
  // is joined and nothing ended from here.
  if (view.acceptedByThisSession !== true) return say(state, answering, "setup_failed");
  return { ...tryJoin(state, { ...answering, step: "joining", posting: false, callId: view.call.id }, slot), over };
}

function onTimer(state: YesState, answering: Answering, name: YesTimer, slot: CallSlotState): YesStep {
  const { step, posting, joinSent } = answering;
  const open = step === "sending" || step === "reading";
  if (name === "limit") return open ? giveUp(state, answering) : to(state);
  if (name === "retry") return open && !posting ? set(state, { ...answering, posting: true }, send(answering)) : to(state);
  if (step !== "joining") return to(state);
  if (name === "rejoin") {
    if (joinSent) return to(state);
    const rested = { ...answering, paused: false };
    return slot === "free" ? tryJoin(state, rested, slot) : set(state, rested);
  }
  if (name === "net") return joinSent ? giveUp(state, answering, "end") : to(state);
  // With a join out, its answer decides: a refusal then ends it at once.
  return joinSent ? set(state, { ...answering, slotWait: "over" }) : giveUp(state, answering, "end");
}

/** The call's slot may be free when the join comes back refused: the next one waits for the pause. */
function refused(state: YesState, answering: Answering): YesStep {
  const waited = waitForSlot(state, { ...answering, paused: true });
  if (answering.slotWait === "over") return waited;
  return { ...waited, effects: [...waited.effects, timer("rejoin", answering.requestId, REJOIN_PAUSE_MS)] };
}

function answerNext(state: YesState, input: YesInput, slot: CallSlotState): YesStep {
  const { answering } = state;
  // A second yes cannot come: the machine takes one only for a drawn card, and none is drawn while one is answered.
  if (input.type === "yes") {
    const { requestId, from } = input;
    const sending: Answering = { requestId, from, step: "sending", text: null, posting: true, pauses: 0, repeated: false,
      callId: null, joinSent: false, paused: false, slotWait: "none" };
    return to({ ...state, answering: sending, inCall: null }, send(sending), timer("limit", requestId, ANSWER_LIMIT_MS));
  }
  if (answering === null || input.type === "online") return to(state);
  if (input.type === "callSlot") {
    // With a join out the call controller decides: a slot that turns busy changes nothing.
    const waiting = answering.step === "joining" && !answering.joinSent && !answering.paused && input.slot === "free";
    return waiting ? tryJoin(state, answering, input.slot) : to(state);
  }
  // The clean-up's own read is not the front's.
  if (input.type === "readAfter") return to(state);
  if (("request" in input ? input.request.id : input.requestId) !== answering.requestId) return to(state);
  const { step, posting, requestId } = answering;
  switch (input.type) {
    case "accepted":
      return step === "sending" && posting ? accepted(state, answering, input.view, slot) : to(state);
    case "failed":
      if (input.of === "accept") return step === "sending" && posting ? acceptFailed(state, answering, input.failure) : to(state);
      if (step !== "reading") return to(state);
      return input.failure.kind === "not_found" ? say(state, answering, "no_longer_open") : later(state, answering);
    case "read":
      if (step !== "reading") return to(state);
      if (input.request.status !== "pending") return say(state, answering, "no_longer_open");
      return to({ ...state, answering: null, inCall: requestId });
    case "timer":
      return input.timer === "leave" ? to(state) : onTimer(state, answering, input.timer, slot);
    case "cancel":
    case "blockCancel":
      return cancel(state, answering, input.type === "blockCancel");
    case "callRead":
    case "declined":
    case "ended":
      return to(state);
    case "joinRefused":
      return step === "joining" && answering.joinSent ? refused(state, answering) : to(state);
    case "joined":
      return step === "joining" ? to({ ...state, answering: null }) : to(state);
    case "joinOver":
      // No "End": the call controller has sent it where one is needed.
      if (step !== "joining") return to(state);
      return input.silent ? to({ ...state, answering: null }) : say(state, answering, "setup_failed");
    case "close":
      return step === "said" ? to({ ...state, answering: null }) : to(state);
  }
}

/** Inputs that only the yes in front hears. */
const FRONT_ONLY = ["yes", "joined", "joinOver", "joinRefused", "close", "cancel", "blockCancel", "callSlot"];

export function yesNext(state: YesState, input: YesInput, slot: CallSlotState): YesStep {
  // What is being cleaned up hears its own replies first, then the yes in front.
  const isLeaveInput = !FRONT_ONLY.includes(input.type);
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
