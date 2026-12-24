import type { AccountId, TalkRequest } from "@yaarian/shared";

import type { PracticeFailure } from "./practiceApi";

/**
 * The side of the person who is asked (T-041 S7, plan 2.2 and section 10): `next(state, input) -> { state, effects }`.
 * No timer, network or screen inside, and no state is changed in place. The runtime turns effects into requests and
 * timers; a timer set again replaces the one of the same name (and, for `decline`, the same request).
 * This slice keeps the cards (rules 1, 2, 5, 6). The yes is the next one.
 */

const READ_AFTER_END_MS = 2_000;
const READ_AGAIN_MS = 10_000;
const READS_AFTER_END = 6;
const DECLINE_PAUSES_MS = [1_000, 2_000] as const;

/** The phone's call apart from the requests here. `talking` lasts until the call's screen is closed. */
export type CallSlotState = "free" | "ringing" | "talking";
export type AnswerTimer = "read" | "decline";

interface Known {
  request: TalkRequest;
  /** When the server last said it is open: a list asked for before that may not remove it. */
  heardAt: number;
}

interface Decline {
  tries: number;
  sending: boolean;
}

export interface AnswerState {
  me: AccountId;
  /** The open requests to me. */
  known: Readonly<Record<string, Known>>;
  /** The request at the front. It stays there as long as it is known. */
  shownId: string | null;
  /** Set while the front card must be read before it is drawn: only a word asked for from then on counts. */
  checkSince: number | null;
  /** Reads of the front card since its length was over. */
  reads: number;
  reading: { id: string; at: number } | null;
  /** When each request was first met. Its length is counted from then and never anew. */
  seenAt: Readonly<Record<string, number>>;
  /** Never a card again: "Not now", a block, or a final word. */
  dismissed: readonly string[];
  blockedAt: Readonly<Record<string, number>>;
  declining: Readonly<Record<string, Decline>>;
  slot: CallSlotState;
}

export const ANSWER_IDLE = (me: AccountId): AnswerState => ({
  me, known: {}, shownId: null, checkSince: null, reads: 0, reading: null, seenAt: {}, dismissed: [], blockedAt: {},
  declining: {}, slot: "free",
});

export type AnswerInput = { now: number } & (
  | { type: "start" | "online" | "foreground" }
  /** `startedAt`: when this list was asked for. */
  | { type: "list"; requests: readonly TalkRequest[]; startedAt: number }
  | { type: "event" | "read"; request: TalkRequest }
  | { type: "failed"; of: "read" | "decline"; requestId: string; failure: PracticeFailure }
  | { type: "declined"; requestId: string }
  | { type: "timer"; timer: AnswerTimer; requestId: string }
  | { type: "notNow"; requestId: string }
  | { type: "callSlot"; slot: CallSlotState }
  /** By this phone or, as an event, by another one of mine. */
  | { type: "blocked"; accountId: AccountId }
);

export type AnswerEffect =
  | { type: "readList" }
  | { type: "readOne"; requestId: string }
  | { type: "decline"; requestId: string }
  | { type: "setTimer"; timer: AnswerTimer; requestId: string; delayMs: number };

export interface Step {
  state: AnswerState;
  effects: readonly AnswerEffect[];
}

/** What to draw: the card and how many more wait behind it (those are not read, so the number can be high). */
export function card(state: AnswerState): { request: TalkRequest; more: number } | null {
  const { slot, shownId, checkSince, known } = state;
  if (slot !== "free" || shownId === null || checkSince !== null) return null;
  return { request: known[shownId]!.request, more: Object.keys(known).length - 1 };
}

const to = (state: AnswerState, ...effects: AnswerEffect[]): Step => ({ state, effects });
const setTimer = (timer: AnswerTimer, requestId: string, delayMs: number): AnswerEffect =>
  ({ type: "setTimer", timer, requestId, delayMs });
const without = <T>(from: Readonly<Record<string, T>>, id: string): Record<string, T> =>
  Object.fromEntries(Object.entries(from).filter(([key]) => key !== id));

const lengthOf = ({ createdAt, expiresAt }: TalkRequest): number => Date.parse(expiresAt) - Date.parse(createdAt);
const remaining = (state: AnswerState, id: string, now: number): number =>
  lengthOf(state.known[id]!.request) - (now - state.seenAt[id]!);

/** Rule 2: the next read of the front card. Capped, so that a clock set back cannot put it off for ever. */
function armRead(state: AnswerState, now: number): AnswerEffect {
  const id = state.shownId!;
  const left = remaining(state, id, now);
  const delay = left <= 0 ? READ_AGAIN_MS : Math.min(left, lengthOf(state.known[id]!.request)) + READ_AFTER_END_MS;
  return setTimer("read", id, delay);
}

function read(state: AnswerState, now: number): Step {
  const id = state.shownId!;
  return to({ ...state, reading: { id, at: now } }, { type: "readOne", requestId: id });
}

/** Rule 1: when the front card is gone, the oldest comes. One whose length is over is read before it is drawn. */
function front(step: Step, now: number): Step {
  const { state, effects } = step;
  if (state.shownId !== null && state.known[state.shownId] !== undefined) return step;
  const [oldest] = Object.values(state.known)
    .map((known) => known.request)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  if (oldest === undefined) return to({ ...state, shownId: null, checkSince: null, reads: 0 }, ...effects);
  const over = remaining({ ...state, shownId: oldest.id }, oldest.id, now) <= 0;
  const free = state.slot === "free";
  const shown: AnswerState = { ...state, shownId: oldest.id, reads: 0, checkSince: over || !free ? now : null };
  if (!free) return to(shown, ...effects);
  const then = over ? read(shown, now) : to(shown, armRead(shown, now));
  return to(then.state, ...effects, ...then.effects);
}

const forget = (state: AnswerState, id: string): AnswerState => ({ ...state, known: without(state.known, id) });
/** Gone and never a card again. */
const dismiss = (state: AnswerState, id: string): AnswerState =>
  state.dismissed.includes(id) ? forget(state, id) : { ...forget(state, id), dismissed: [...state.dismissed, id] };

/** A word of the server about one request, true at `heardAt`. A final word stays. */
function admit(state: AnswerState, request: TalkRequest, heardAt: number, now: number): AnswerState {
  const { id } = request;
  if (request.recipient !== state.me) return state;
  if (request.status !== "pending") return dismiss(state, id);
  if (state.dismissed.includes(id)) return state;
  const confirms = state.shownId === id && state.checkSince !== null && heardAt >= state.checkSince;
  return {
    ...state,
    known: { ...state.known, [id]: { request, heardAt: Math.max(heardAt, state.known[id]?.heardAt ?? heardAt) } },
    seenAt: { [id]: now, ...state.seenAt },
    checkSince: confirms ? null : state.checkSince,
  };
}

/** A list or an event may have confirmed the front card: then its timer starts again. */
function heard(before: AnswerState, state: AnswerState, now: number): Step {
  const cleared = before.checkSince !== null && state.checkSince === null && state.known[state.shownId!] !== undefined;
  return front(to(state, ...(cleared ? [armRead(state, now)] : [])), now);
}

function listed(state: AnswerState, requests: readonly TalkRequest[], startedAt: number, now: number): Step {
  const listedIds = new Set(requests.map((request) => request.id as string));
  const kept = Object.entries(state.known).filter(([id, known]) => listedIds.has(id) || known.heardAt >= startedAt);
  const merged = requests
    .filter((request) => !((state.blockedAt[request.requester] ?? -Infinity) >= startedAt))
    .reduce((all, request) => admit(all, request, startedAt, now), { ...state, known: Object.fromEntries(kept) });
  return heard(state, merged, now);
}

/** After a read of the front card, whatever it brought. After six since the length was over the card goes. */
function afterRead(state: AnswerState, id: string, now: number): Step {
  if (state.shownId !== id || state.known[id] === undefined) return to(state);
  if (remaining(state, id, now) > 0) {
    return to(state, state.checkSince === null ? armRead(state, now) : setTimer("read", id, READ_AGAIN_MS));
  }
  const reads = state.reads + 1;
  // Not dismissed: the next list may bring it back.
  if (reads >= READS_AFTER_END) return to({ ...forget(state, id), shownId: null });
  return to({ ...state, reads }, setTimer("read", id, READ_AGAIN_MS));
}

function declineFailed(state: AnswerState, id: string, failure: PracticeFailure): Step {
  const decline = state.declining[id];
  if (decline === undefined) return to(state);
  const again = failure.kind === "no_answer" || failure.kind === "server" || failure.kind === "rate_limited";
  const pause = DECLINE_PAUSES_MS[decline.tries - 1];
  // Given up: the request runs out by itself, which is the same for the asker.
  if (!again || pause === undefined) return to({ ...state, declining: without(state.declining, id) });
  return to({ ...state, declining: { ...state.declining, [id]: { ...decline, sending: false } } }, setTimer("decline", id, pause));
}

function sendDecline(state: AnswerState, id: string): Step {
  const decline = state.declining[id];
  if (decline === undefined || decline.sending) return to(state);
  const sent = { tries: decline.tries + 1, sending: true };
  return to({ ...state, declining: { ...state.declining, [id]: sent } }, { type: "decline", requestId: id });
}

function onSlot(state: AnswerState, slot: CallSlotState, now: number): Step {
  const changed: AnswerState = { ...state, slot };
  if (slot !== "free" || state.slot === "free" || state.shownId === null) return to(changed);
  // The server may have ended it under the call: nothing is drawn before a new word.
  return read({ ...changed, checkSince: now, reads: 0 }, now);
}

export function next(state: AnswerState, input: AnswerInput): Step {
  const { now } = input;
  switch (input.type) {
    case "start":
    case "foreground":
      return to(state, { type: "readList" });
    case "online": {
      const sent = Object.keys(state.declining).reduce<Step>((step, id) => {
        const one = sendDecline(step.state, id);
        return to(one.state, ...step.effects, ...one.effects);
      }, to(state));
      return to(sent.state, { type: "readList" }, ...sent.effects);
    }
    case "list":
      return listed(state, input.requests, input.startedAt, now);
    case "event":
      return heard(state, admit(state, input.request, now, now), now);
    case "read": {
      const { id } = input.request;
      const asked = state.reading?.id === id ? state.reading.at : null;
      const done: AnswerState = asked === null ? state : { ...state, reading: null };
      const admitted = admit(done, input.request, asked ?? now, now);
      return front(afterRead(admitted, id, now), now);
    }
    case "failed": {
      const { requestId: id, failure } = input;
      if (input.of === "decline") return declineFailed(state, id, failure);
      const done: AnswerState = state.reading?.id === id ? { ...state, reading: null } : state;
      return front(failure.kind === "not_found" ? to(dismiss(done, id)) : afterRead(done, id, now), now);
    }
    case "declined":
      return to({ ...state, declining: without(state.declining, input.requestId) });
    case "timer": {
      const { requestId: id, timer } = input;
      if (timer === "decline") return sendDecline(state, id);
      const due = id === state.shownId && state.slot === "free" && state.reading?.id !== id;
      return due ? read(state, now) : to(state);
    }
    case "notNow": {
      const { requestId: id } = input;
      // Each tap names the card it was drawn for.
      if (card(state)?.request.id !== id) return to(state);
      const gone = { ...dismiss(state, id), declining: { ...state.declining, [id]: { tries: 1, sending: true } } };
      return front(to(gone, { type: "decline", requestId: id }), now);
    }
    case "callSlot":
      return onSlot(state, input.slot, now);
    case "blocked": {
      const theirs = Object.values(state.known).filter((known) => known.request.requester === input.accountId);
      const gone = theirs.reduce((all, known) => dismiss(all, known.request.id), state);
      return front(to({ ...gone, blockedAt: { ...gone.blockedAt, [input.accountId]: now } }), now);
    }
  }
}
