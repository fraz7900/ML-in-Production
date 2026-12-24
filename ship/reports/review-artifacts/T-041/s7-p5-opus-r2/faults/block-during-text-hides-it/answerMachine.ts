import type { AccountId, TalkRequest } from "@yaarian/shared";

import { YES_IDLE, yesNext, type YesEffect, type YesInput, type YesState } from "./answerYes";

/**
 * The side of the person who is asked (T-041 S7, plan 2.2 and section 10): `next(state, input) -> { state, effects }`.
 * No timer, network or screen inside, and no state is changed in place. The runtime turns effects into requests.
 * Here are the cards: which requests are known and which one is in front (rules 1, 5, 6). The yes is in `answerYes`.
 *
 * What the runtime (P6) must keep; the machine's promises depend on it:
 * 1. `accept`, `readCall` and `end` have no time limit of their own: each gets one of 10 s and then answers `failed`.
 *    The accept is aborted on the `limit` timer of a yes that is still wanted.
 * 2. After "Cancel" or a block the accept on its way is not aborted, and its `limit` timer keeps running.
 * 3. A timer set again replaces the one of the same name AND request, for every name.
 * 4. `join` is answered at once and in order: false gives `joinRefused`, then `callSlot`. After true exactly one of
 *    `joined` (only when connected) and `joinOver`. `joinPractice` on a call read as ended calls `onOver` before it
 *    returns false: report `joinOver` first.
 * 5. An `end` for a call whose join is out also takes back the slot that `joinPractice` made.
 * 6. `now` and `startedAt` come from one clock that never goes back.
 * 7. `callSlot` describes other calls only; the call's screen counts as `talking` until it is closed.
 * 8. Each reply goes back under the name of its effect: `readOne` as `read`, `readAfter` as `readAfter`, a failure with
 *    that `of`. One read of one kind for a request at a time.
 */

/** The phone's call apart from the requests here. `talking` lasts until the call's screen is closed. */
export type CallSlotState = "free" | "ringing" | "talking";

interface Known {
  request: TalkRequest;
  /** When the server last said it is open: a list asked for before that may not remove it. */
  heardAt: number;
}

export interface AnswerState {
  me: AccountId;
  /** The open requests to me. */
  known: Readonly<Record<string, Known>>;
  /** The request at the front. It stays there as long as it is known. */
  shownId: string | null;
  /** Never a card again: "Not now", a block, or a final word. */
  dismissed: readonly string[];
  /** Askers I blocked in this run: nothing of theirs becomes a card, however late it arrives. */
  blocked: readonly string[];
  /** When the newest list taken in was asked for: an older one says nothing new. */
  listedAt: number;
  slot: CallSlotState;
  /** While a yes is being answered, or its text is up, no card is drawn. */
  yes: YesState;
}

export const ANSWER_IDLE = (me: AccountId): AnswerState => ({
  me, known: {}, shownId: null, dismissed: [], blocked: [], listedAt: -Infinity, slot: "free", yes: YES_IDLE,
});

export type AnswerInput = YesFollowUp | ({ now: number } & (
  | { type: "start" | "online" | "foreground" }
  /** `startedAt`: when this list was asked for. */
  | { type: "list"; requests: readonly TalkRequest[]; startedAt: number }
  | { type: "event"; request: TalkRequest }
  | { type: "notNow" | "yes"; requestId: string }
  | { type: "callSlot"; slot: CallSlotState }
  /** By this phone or, as an event, by another one of mine. */
  | { type: "blocked"; accountId: AccountId }
));

/** What answers a yes: passed on as it is. */
type YesFollowUp = Exclude<YesInput, { type: "yes" | "callSlot" | "online" }>;

export type AnswerEffect = { type: "readList" } | YesEffect;

export interface Step {
  state: AnswerState;
  effects: readonly AnswerEffect[];
}

/**
 * What to draw: the card and how many more wait behind it. No card while the phone rings or talks; one that comes back
 * is drawn anew. `inCall`: say on it that no yes is possible during another call.
 */
export function card(state: AnswerState): { request: TalkRequest; more: number; inCall: boolean } | null {
  const { slot, shownId, known, yes } = state;
  if (slot !== "free" || shownId === null || yes.answering !== null) return null;
  return { request: known[shownId]!.request, more: Object.keys(known).length - 1, inCall: yes.inCall === shownId };
}

const to = (state: AnswerState, ...effects: AnswerEffect[]): Step => ({ state, effects });
const without = <T>(from: Readonly<Record<string, T>>, id: string): Record<string, T> =>
  Object.fromEntries(Object.entries(from).filter(([key]) => key !== id));

/** Rule 1: when the front card is gone, the oldest comes. */
function front(step: Step): Step {
  const { state, effects } = step;
  if (state.shownId !== null && state.known[state.shownId] !== undefined) return step;
  const [oldest] = Object.values(state.known)
    .map((known) => known.request)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  return to({ ...state, shownId: oldest?.id ?? null }, ...effects);
}

/** Gone and never a card again. */
function dismiss(state: AnswerState, id: string): AnswerState {
  const known = without(state.known, id);
  return { ...state, known, dismissed: state.dismissed.includes(id) ? state.dismissed : [...state.dismissed, id] };
}

/** A word of the server about one request, true at `heardAt`. A final word stays. */
function admit(state: AnswerState, request: TalkRequest, heardAt: number): AnswerState {
  const { id } = request;
  if (request.recipient !== state.me || state.blocked.includes(request.requester)) return state;
  if (request.status !== "pending") return dismiss(state, id);
  if (state.dismissed.includes(id)) return state;
  const known = { request, heardAt: Math.max(heardAt, state.known[id]?.heardAt ?? heardAt) };
  return { ...state, known: { ...state.known, [id]: known } };
}

function listed(state: AnswerState, requests: readonly TalkRequest[], startedAt: number): AnswerState {
  if (startedAt < state.listedAt) return state;
  const listedIds = new Set(requests.map((request) => request.id as string));
  const kept = Object.entries(state.known).filter(([id, known]) => listedIds.has(id) || known.heardAt >= startedAt);
  const taken: AnswerState = { ...state, known: Object.fromEntries(kept), listedAt: startedAt };
  return requests.reduce((all, request) => admit(all, request, startedAt), taken);
}

function answer(state: AnswerState, input: YesInput): Step {
  const running = state.yes.answering;
  const gone = running !== null && state.known[running.requestId] === undefined;
  const step = yesNext(state.yes, input, state.slot, gone);
  const answered: AnswerState = { ...state, yes: step.state };
  return front(to(step.over === undefined ? answered : dismiss(answered, step.over), ...step.effects));
}

export function next(state: AnswerState, input: AnswerInput): Step {
  const { now } = input;
  switch (input.type) {
    case "start":
    case "foreground":
      return to(state, { type: "readList" });
    case "online": {
      const cleaned = answer(state, { type: "online", now });
      return to(cleaned.state, { type: "readList" }, ...cleaned.effects);
    }
    case "list":
      return front(to(listed(state, input.requests, input.startedAt)));
    case "event":
      return front(to(admit(state, input.request, now)));
    case "notNow": {
      const { requestId } = input;
      // Each tap names the card it was drawn for.
      if (card(state)?.request.id !== requestId) return to(state);
      return front(to(dismiss(state, requestId), { type: "decline", requestId }));
    }
    case "yes": {
      const drawn = card(state)?.request;
      return drawn?.id === input.requestId ? answer(state, { ...input, type: "yes", from: drawn.requester }) : to(state);
    }
    case "callSlot":
      return answer({ ...state, slot: input.slot }, input);
    case "accepted":
    case "failed":
    case "read":
    case "readAfter":
    case "timer":
    case "joined":
    case "joinOver":
    case "joinRefused":
    case "close":
    case "cancel":
    case "declined":
    case "callRead":
    case "ended":
      return answer(state, input);
    case "blocked": {
      // A yes to this person that is not through is walked away from, like "Cancel".
      const running = state.yes.answering;
      const left = running?.from === input.accountId && running.step === "said"
        ? to({ ...state, yes: { ...state.yes, answering: null } })
        : running?.from === input.accountId
        ? answer(state, { type: "cancel", requestId: running.requestId, now })
        : to(state);
      const theirs = Object.values(left.state.known).filter((known) => known.request.requester === input.accountId);
      const gone = theirs.reduce((all, known) => dismiss(all, known.request.id), left.state);
      return front(to({ ...gone, blocked: [...gone.blocked, input.accountId] }, ...left.effects));
    }
  }
}
