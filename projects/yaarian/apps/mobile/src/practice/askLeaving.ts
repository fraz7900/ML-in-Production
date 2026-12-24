/**
 * A request the asker has walked away from and that is not settled yet (plan 2.1, rules 9, 10 and 12). There is at
 * most one: a new tap is not sent before it is settled. Pure, like `askMachine.ts`.
 */
import { TALK_REQUEST_TTL_SECONDS, type TalkRequest } from "@yaarian/shared";

import type { AskInput, AskState, Attempt, Step } from "./askMachine";

const PAUSES_MS = [1_000, 2_000, 4_000, 10_000] as const;
/** By then a request's length has surely passed and the server has ended it. */
const GIVE_UP_MS = 2 * TALK_REQUEST_TTL_SECONDS * 1_000;

export interface Leaving {
  /** Null while the reply to the POST, or the list, has not said it. */
  id: string | null;
  /** Sent by this run: only then is an accepted call ended. */
  mine: boolean;
  /** To find it in the list while there is no id. */
  attempt: Attempt | null;
  posting: boolean;
  busy: boolean;
  since: number;
  tries: number;
  /** The call whose "End" has no answer yet. */
  ending: string | null;
}

export const idle = (state: AskState): AskState => ({ ...state, phase: "none", attempt: null, request: null, underRing: false });

/** Whether `r` can be this tap's, whatever its status. */
export const sameTap = (me: string, attempt: Attempt, r: TalkRequest): boolean =>
  r.requester === me && r.recipient === attempt.to && r.language === attempt.language && r.promptId === attempt.promptId &&
  !attempt.before.includes(r.id);

/** The requests of `requests` that can be this tap's and are not over. */
export function fitting(me: string, attempt: Attempt, requests: readonly TalkRequest[]): TalkRequest[] {
  return requests.filter((r) => sameTap(me, attempt, r) && (r.status === "pending" || r.status === "accepted"));
}

const behind = (since: number, id: string | null, mine: boolean, attempt: Attempt | null): Leaving =>
  ({ id, mine, attempt, posting: false, busy: false, since, tries: 0, ending: null });

/** "End" goes out once. A new tap waits until it is answered (`ended`): the server may still count the call. */
export function end(state: AskState, callId: string, now: number): Step {
  return { state: { ...state, leaving: { ...behind(now, null, true, null), ending: callId } }, effects: [{ type: "endCall", callId }] };
}

const settled = (state: AskState): Step => ({ state: { ...state, leaving: null }, effects: [] });
const going = (state: AskState, leaving: Leaving): AskState => ({ ...state, leaving: { ...leaving, busy: true } });

/** Every question takes a number: only the answer to the last one counts. */
export const readList = (state: AskState): Step =>
  ({ state: { ...state, asked: state.asked + 1 }, effects: [{ type: "readList", asked: state.asked + 1 }] });
export const readOne = (state: AskState, requestId: string): Step =>
  ({ state: { ...state, asked: state.asked + 1 }, effects: [{ type: "readOne", requestId, asked: state.asked + 1 }] });

const sendCancel = (state: AskState, leaving: Leaving): Step =>
  ({ state: going(state, leaving), effects: [{ type: "cancelRequest", requestId: leaving.id! }] });
const look = (state: AskState, leaving: Leaving): Step => readList(going(state, leaving));

function later(state: AskState, leaving: Leaving): Step {
  const delayMs = PAUSES_MS[Math.min(leaving.tries, PAUSES_MS.length - 1)]!;
  return {
    state: { ...state, leaving: { ...leaving, busy: false, tries: leaving.tries + 1 } },
    effects: [{ type: "setTimer", timer: "leave", delayMs }],
  };
}

/** What a word about the request left behind does. */
function heard(state: AskState, leaving: Leaving, request: TalkRequest): Step | null {
  if (request.status === "pending") return null;
  return request.status === "accepted" && leaving.mine ? end(state, request.callId!, leaving.since) : settled(state);
}

/** "Cancel", or a block of the person asked: the screen closes at once. */
export function leave(state: AskState, now: number): Step {
  const { phase, attempt, request } = state;
  // What was asked before "Cancel" answers nothing after it. With a request already left behind, the questions are its.
  const gone = { ...idle(state), asked: state.leaving === null ? state.asked + 1 : state.asked };
  const left = behind(now, null, true, attempt);
  if (phase === "waiting" || phase === "joining") {
    const leaving = { ...left, id: request!.id };
    return heard(gone, leaving, request!) ?? sendCancel(gone, leaving);
  }
  // Nothing was sent, or what the server holds is not this tap's (rule 11).
  const sent = attempt?.sentAt != null && (phase === "sending" || phase === "notSent" || phase === "unsure");
  const maybeStored = sent && (attempt.posting || attempt.unclear);
  if (!maybeStored || (phase === "unsure" && state.unsureWhy === "conflict")) return { state: gone, effects: [] };
  if (attempt.posting) return { state: { ...gone, leaving: { ...left, posting: true } }, effects: [] };
  return look(gone, left);
}

/** "Cancel it" at "You already have an open request": A's own act, on a request this run did not send. */
export function cancelOpen(state: AskState, now: number): Step {
  return sendCancel(idle(state), behind(now, state.request!.id, false, null));
}

function due(state: AskState, leaving: Leaving, now: number): Step {
  if (leaving.busy || leaving.posting) return { state, effects: [] };
  if (leaving.id !== null) return sendCancel(state, leaving);
  return now - leaving.since >= GIVE_UP_MS ? settled(state) : look(state, leaving);
}

function listed(state: AskState, leaving: Leaving, requests: readonly TalkRequest[]): Step {
  const fits = fitting(state.me, leaving.attempt!, requests);
  if (fits.length !== 1) return settled(state);
  const found = { ...leaving, id: fits[0]!.id };
  const request = state.finals[found.id] ?? fits[0]!;
  return heard(state, found, request) ?? sendCancel(state, found);
}

/** The input's effect on the request left behind, or null when the input is not about it. */
export function onLeaving(state: AskState, input: AskInput): Step | null {
  const leaving = state.leaving!;
  if (leaving.ending !== null) return input.type === "ended" && input.callId === leaving.ending ? settled(state) : null;
  const answered: AskState = { ...state, offline: false };
  switch (input.type) {
    case "reply": {
      const { request, of } = input;
      if (of === "create" ? !leaving.posting : request.id !== leaving.id) return null;
      const known = { ...leaving, id: request.id, posting: false };
      const final = state.finals[request.id] ?? request;
      return heard(answered, known, final) ?? (of === "create" ? sendCancel(answered, known) : later(answered, known));
    }
    case "event": {
      return input.request.id === leaving.id ? heard(state, leaving, input.request) : null;
    }
    case "failed": {
      const { kind } = input.failure;
      const unknown = kind === "no_answer" || kind === "server" || kind === "unreadable";
      const told: AskState = { ...state, offline: kind === "no_answer" };
      if (input.of === "create") {
        if (!leaving.posting) return null;
        // A 429 after an unclear answer says nothing about that first POST.
        const stored = unknown || (kind === "rate_limited" && leaving.attempt!.unclear);
        return stored ? look(told, { ...leaving, attempt: { ...leaving.attempt!, unclear: true }, posting: false }) : settled(told);
      }
      if ("requestId" in input && input.requestId !== leaving.id) return null;
      if (input.of === "cancel" && kind === "conflict") {
        return readOne(going(told, leaving), leaving.id!);
      }
      if (input.of === "cancel" && !unknown && kind !== "rate_limited") return settled(told);
      if (input.of === "read" && kind === "not_found") return settled(told);
      if (input.of === "list" && input.now - leaving.since >= GIVE_UP_MS) return settled(told);
      return later(told, leaving);
    }
    case "list":
      return leaving.id === null && !leaving.posting ? listed(answered, leaving, input.requests) : null;
    case "timer":
      return input.timer === "leave" ? due(state, leaving, input.now) : null;
    case "online":
      return due(state, leaving, input.now);
    default:
      return null;
  }
}
