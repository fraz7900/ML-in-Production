import type { AccountId, TalkRequest } from "@yaarian/shared";

import { leave } from "./answerLeave";
import { overWhileReading, YES_IDLE, yesNext, type YesEffect, type YesInput, type YesState } from "./answerYes";
import type { PracticeFailure } from "./practiceApi";

/**
 * The side of the person who is asked (T-041 S7, plan 2.2 and section 10): `next(state, input) -> { state, effects }`.
 * No timer, network or screen inside, and no state is changed in place. The runtime turns effects into requests.
 * Here are the cards: which requests are known, which one is in front and when it is read again (rules 1, 2, 5, 6).
 * The yes is in `answerYes`, "Not now" is sent by `answerLeave`.
 *
 * What the runtime (P6) must keep; the machine's promises depend on it:
 * 1. `accept`, `readCall` and `end` have no time limit of their own: each gets one of 10 s and then answers `failed`.
 *    The accept is aborted on the `limit` timer of a yes that is still wanted.
 * 2. After "Cancel" or a block the accept on its way is not aborted, and its `limit` timer keeps running.
 * 3. A timer set again replaces the one of the same name AND request, for every name.
 * 4. `join` is answered at once and in order: false gives `joinRefused`, then `callSlot` (the pause before the next
 *    join is the machine's). After true exactly one of `joined` (only when connected) and `joinOver`. `joinPractice`
 *    on a call read as ended calls `onOver` before it returns false: report `joinOver` first. `joinOver` is `silent`
 *    after a block (`onOver(blocked)`) and after my own "End call" (the controller's `hangUp`).
 * 5. An `end` for a call whose join is out goes through the controller's `takeBackPractice`, which frees the slot
 *    without an ended screen and sends the one "End"; its settling is `ended`. Without a held join the runtime sends its
 *    own. After a block with a join out the machine sends no `end`; the controller ends the call and frees the slot.
 * 6. `now` and `startedAt` come from one clock that never goes back.
 * 7. `callSlot` describes other calls only; the call's screen counts as `talking` until it is closed.
 * 8. Each reply goes back under the name of its effect: `readOne` as `read`, `readAfter` as `readAfter`, a failure with
 *    that `of`. One read of one kind for a request at a time.
 * 9. The two words of a join may come before `joinPractice` has returned: keep the new state before performing the
 *    effects, and feed inputs one at a time.
 * 10. `join` names only the call. `joinPractice` also needs the call as read, the request and the name: keep the view of
 *     `accepted` (up to 10 s old at the join) or read the call again.
 * 11. After `joined` the next card is drawn at once: report `callSlot` `talking` before `joined`.
 * 12. `blocked` comes at the tap. A block the server refuses for good (4xx) is told with `blockFailed`, unless the
 *     person is blocked anyway or another block of them is still out (`blockWatch.ts`).
 * 13. `readCard` answers as `cardRead` or `cardFailed`, each one once, so it needs a time limit (the request's own).
 */

/** Rule 2: the first read after the request's length, the next ones, and how many there are once the length is over. */
const READ_AFTER_END_MS = 2_000;
const READ_AGAIN_MS = 10_000;
const READS_AFTER_END = 6;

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
  /** The server's last word on these was given: my own ask brings none of them back from an older list (2653). */
  ended: readonly string[];
  /** Askers I blocked in this run: nothing of theirs becomes a card, however late it arrives. */
  blocked: readonly string[];
  /** When the newest list taken in was asked for: an older one says nothing new. */
  listedAt: number;
  slot: CallSlotState;
  /** The card's report and block panel lies over it. Reads go on; uncovering counts as coming into sight. */
  covered: boolean;
  /** While a yes is being answered, or its text is up, no card is drawn. */
  yes: YesState;
  /** When each request was first met. Its length is counted from then and never anew. */
  seen: Readonly<Record<string, number>>;
  /** Not drawn before a word asked for from this time on says that it is still open. */
  stale: Readonly<Record<string, number>>;
  /** The card reads that are out, with the time each was sent. */
  asking: Readonly<Record<string, number>>;
  /** Reads of the front card since its length was over. */
  reads: number;
}

export const ANSWER_IDLE = (me: AccountId): AnswerState => ({
  me, known: {}, shownId: null, dismissed: [], ended: [], blocked: [],listedAt: -Infinity, slot: "free", covered: false, yes: YES_IDLE,
  seen: {}, stale: {}, asking: {}, reads: 0,
});

export type AnswerInput = YesFollowUp | ({ now: number } & (
  | { type: "start" | "online" | "foreground" }
  /** `startedAt`: when this list was asked for. */
  | { type: "list"; requests: readonly TalkRequest[]; startedAt: number }
  | { type: "event"; request: TalkRequest }
  | { type: "notNow" | "yes"; requestId: string }
  | { type: "callSlot"; slot: CallSlotState }
  | { type: "covered"; covered: boolean }
  /** By this phone or, as an event, by another one of mine. It counts at once. */
  | { type: "blocked"; accountId: AccountId }
  /** The server refused that block: it is forgotten. */
  | { type: "blockFailed"; accountId: AccountId }
  /** I asked this person and their open request came back in the list of my 409: nothing else brings a card back. */
  | { type: "askedAgain"; request: TalkRequest }
  | { type: "cardRead"; request: TalkRequest }
  | { type: "cardFailed"; requestId: string; failure: PracticeFailure }
  | { type: "timer"; timer: "card"; requestId: string }
));

/** What answers a yes: passed on as it is. */
type YesFollowUp = Exclude<YesInput, { type: "yes" | "callSlot" | "online" | "blockCancel" }>;

export type AnswerEffect =
  | { type: "readList" }
  | { type: "readCard"; requestId: string }
  | { type: "setTimer"; timer: "card"; requestId: string; delayMs: number }
  | YesEffect;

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
  if (slot !== "free" || shownId === null || yes.answering !== null || state.stale[shownId] !== undefined) return null;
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

/**
 * A card I had put away comes back, and a "Not now" that was not told yet is not tried again. One that a call of mine may
 * be in (the yes walked away from) stays away until that is cleaned up.
 */
function askedAgain(state: AnswerState, request: TalkRequest, now: number): Step {
  const { id, requester } = request;
  const leaving = state.yes.leaving[id];
  if (!state.dismissed.includes(id) || state.ended.includes(id) || state.blocked.includes(requester)) return to(state);
  if (leaving !== undefined && leaving.step !== "decline") return to(state);
  const back: AnswerState = {
    ...state,
    dismissed: state.dismissed.filter((other) => other !== id),
    // What an earlier yes met is over: the card does not say it again (F-T-041-2652).
    yes: { ...state.yes, leaving: without(state.yes.leaving, id), inCall: state.yes.inCall === id ? null : state.yes.inCall },
  };
  return front(to(admit(back, request, now, now)));
}

/** A word of the server about one request, true at `heardAt` and taken in at `now`. A final word stays. */
function admit(state: AnswerState, request: TalkRequest, heardAt: number, now: number): AnswerState {
  const { id } = request;
  if (request.recipient !== state.me) return state;
  if (request.status !== "pending") return dismiss({ ...state, ended: [...state.ended, id] }, id);
  if (state.dismissed.includes(id) || state.blocked.includes(request.requester)) return state;
  const known = { request, heardAt: Math.max(heardAt, state.known[id]?.heardAt ?? heardAt) };
  const since = state.stale[id];
  return {
    ...state,
    known: { ...state.known, [id]: known },
    seen: { [id]: now, ...state.seen },
    stale: since !== undefined && heardAt >= since ? without(state.stale, id) : state.stale,
  };
}

function listed(state: AnswerState, requests: readonly TalkRequest[], startedAt: number, now: number): AnswerState {
  if (startedAt < state.listedAt) return state;
  const listedIds = new Set(requests.map((request) => request.id as string));
  const kept = Object.entries(state.known).filter(([id, known]) => listedIds.has(id) || known.heardAt >= startedAt);
  const taken: AnswerState = { ...state, known: Object.fromEntries(kept), listedAt: startedAt };
  return requests.reduce((all, request) => admit(all, request, startedAt, now), taken);
}

/** The request whose card could be on the screen: no call in the way and no yes. */
const inSight = (state: AnswerState): string | null =>
  state.slot === "free" && state.yes.answering === null ? state.shownId : null;
const lengthOf = ({ createdAt, expiresAt }: TalkRequest): number => Date.parse(expiresAt) - Date.parse(createdAt);
const left = (state: AnswerState, id: string, now: number): number =>
  lengthOf(state.known[id]!.request) - (now - state.seen[id]!);
const cardTimer = (requestId: string, delayMs: number): AnswerEffect => ({ type: "setTimer", timer: "card", requestId, delayMs });
/** 2 s after the length is over; capped, so that a clock set back cannot put it off for ever. */
const toEnd = (state: AnswerState, id: string, now: number): number =>
  Math.min(Math.max(left(state, id, now), 0), lengthOf(state.known[id]!.request)) + READ_AFTER_END_MS;

const readCard = ({ state, effects }: Step, requestId: string, now: number): Step => ({
  state: { ...state, asking: { ...state.asking, [requestId]: now } },
  effects: [...effects, { type: "readCard", requestId }],
});

/** After a read of the front card, sent at `askedAt`. Six after the length is over, and the card goes. */
function afterRead(state: AnswerState, id: string, askedAt: number, now: number): Step {
  if (inSight(state) !== id || state.known[id] === undefined) return to(state);
  const since = state.stale[id];
  // It left before the call was over: it says nothing about now.
  if (since !== undefined && askedAt < since) return readCard(to(state), id, now);
  if (left(state, id, now) > 0) return to(state, cardTimer(id, since === undefined ? toEnd(state, id, now) : READ_AGAIN_MS));
  const reads = state.reads + 1;
  // Not dismissed: the next list may bring it back.
  if (reads >= READS_AFTER_END) return to({ ...state, known: without(state.known, id), stale: without(state.stale, id) });
  return to({ ...state, reads }, cardTimer(id, READ_AGAIN_MS));
}

function cardAnswered(state: AnswerState, input: Extract<AnswerInput, { type: "cardRead" | "cardFailed" }>): Step {
  const id: string = input.type === "cardRead" ? input.request.id : input.requestId;
  const askedAt = state.asking[id];
  if (askedAt === undefined) return to(state);
  const answered: AnswerState = { ...state, asking: without(state.asking, id) };
  // A newer list or a block has taken it meanwhile: this older word does not bring it back.
  if (state.known[id] === undefined) return to(answered);
  const told = input.type === "cardRead"
    ? admit(answered, input.request, askedAt, input.now)
    : input.failure.kind === "not_found" ? dismiss(answered, id) : answered;
  return front(afterRead(told, id, askedAt, input.now));
}

/** Not to be drawn before a word asked for from now on. */
const outdate = (state: AnswerState, id: string, now: number): AnswerState =>
  ({ ...state, stale: { ...state.stale, [id]: now } });

const onScreen = (state: AnswerState, id: string): boolean => !state.covered && inSight(state) === id;

/**
 * Whether the card comes into sight on a word that may be old: its length is over, and it waited behind another, behind a
 * text, behind "Connecting" or behind its panel. One that a list has just brought back is as new as a read; so is the one
 * that the read after a 409 has just found open.
 */
function uncoveredLate(before: AnswerState, state: AnswerState, id: string, now: number): boolean {
  const comes = onScreen(state, id) && !onScreen(before, id);
  const justRead = state.yes.inCall === id && before.yes.inCall !== id;
  return comes && !justRead && before.known[id] !== undefined && left(state, id, now) <= 0;
}

/**
 * What the front card needs after any input: when it comes into sight, or a word makes it drawable, its timer starts; one
 * that must not be drawn yet is read at once. Only this card is ever read (rule 10).
 */
function tend(before: AnswerState, step: Step, now: number): Step {
  let { state } = step;
  const id = state.shownId;
  if (id === null) return step;
  if (id !== before.shownId) state = { ...state, reads: 0 };
  if (uncoveredLate(before, state, id, now)) state = outdate(state, id, now);
  const stale = state.stale[id] !== undefined;
  const changed = inSight(state) !== inSight(before) || stale !== (before.stale[id] !== undefined);
  const same = { state, effects: step.effects };
  if (inSight(state) === null || !changed) return same;
  if (stale) return state.asking[id] === undefined ? readCard(same, id, now) : same;
  // After a read the next timer is already set: see `afterRead`.
  const armed = step.effects.some((one) => one.type === "setTimer" && one.timer === "card");
  return armed ? same : { state, effects: [...step.effects, cardTimer(id, toEnd(state, id, now))] };
}

function answer(state: AnswerState, input: YesInput): Step {
  const step = yesNext(state.yes, input, state.slot);
  const answered: AnswerState = { ...state, yes: step.state };
  return front(to(step.over === undefined ? answered : dismiss(answered, step.over), ...step.effects));
}

/** A final word or a list that is already known counts at once, not only when the read after a 409 comes back. */
function settle(step: Step): Step {
  const { state, effects } = step;
  const running = state.yes.answering;
  if (running?.step !== "reading" || state.known[running.requestId] !== undefined) return step;
  const told = dismiss({ ...state, yes: overWhileReading(state.yes) }, running.requestId);
  return to(told, ...effects.filter((effect) => effect.type !== "readOne"));
}

/**
 * A request to me that was accepted has closed my other ones (the server's rule), and their events may be lost. So when
 * such a yes brings no call here, each of them is read before it is drawn (F-T-041-2575). After a call they are anyway.
 */
function swept(before: AnswerState, step: Step, input: AnswerInput): Step {
  const { state } = step;
  const yes = state.yes.answering;
  const had = before.yes.answering;
  const lost = had?.step === "joining" && input.type !== "joined" && yes?.step !== "joining" ? had.requestId : null;
  const told = "request" in input && input.request.status === "accepted" && input.request.recipient === state.me;
  const word: string | null = input.type === "accepted" ? input.requestId : told ? input.request.id : null;
  const id = lost ?? (word !== null && !(yes?.requestId === word && yes.step === "joining") ? word : null);
  if (id === null) return step;
  const others = Object.keys(state.known).filter((other) => other !== id);
  return { ...step, state: others.reduce((all, other) => outdate(all, other, input.now), state) };
}

export function next(state: AnswerState, input: AnswerInput): Step {
  return tend(state, swept(state, settle(apply(state, input)), input), input.now);
}

function apply(state: AnswerState, input: AnswerInput): Step {
  const { now } = input;
  switch (input.type) {
    case "start":
      return to(state, { type: "readList" });
    case "foreground": {
      // The app may have been stopped for long: a card whose length is over waits for the read or the list (F-T-041-2503).
      const id = state.shownId;
      const over = id !== null && left(state, id, now) <= 0;
      return to(over ? { ...outdate(state, id, now), reads: 0 } : state, { type: "readList" });
    }
    case "online": {
      const cleaned = answer(state, { type: "online", now });
      return to(cleaned.state, { type: "readList" }, ...cleaned.effects);
    }
    case "list":
      return front(to(listed(state, input.requests, input.startedAt, now)));
    case "event":
      return front(to(admit(state, input.request, now, now)));
    case "cardRead":
    case "cardFailed":
      return cardAnswered(state, input);
    case "askedAgain":
      return askedAgain(state, input.request, now);
    case "notNow": {
      const { requestId } = input;
      // Each tap names the card it was drawn for.
      if (card(state)?.request.id !== requestId) return to(state);
      // Three tries, also at `online`; then the server ends the request by itself.
      const sent = leave(state.yes.leaving, requestId, "decline");
      const gone = dismiss(state, requestId);
      return front(to({ ...gone, yes: { ...gone.yes, leaving: sent.leaving } }, ...sent.effects));
    }
    case "yes": {
      const drawn = card(state)?.request;
      return drawn?.id === input.requestId ? answer(state, { ...input, type: "yes", from: drawn.requester }) : to(state);
    }
    case "callSlot": {
      // Back from a call or a ring: the server may have ended any of them under it, so each is read before it is drawn.
      const back = input.slot === "free" && state.slot !== "free";
      const stale = back ? Object.fromEntries(Object.keys(state.known).map((id) => [id, now])) : state.stale;
      return answer({ ...state, slot: input.slot, stale, reads: back ? 0 : state.reads }, input);
    }
    case "covered":
      return to({ ...state, covered: input.covered });
    case "timer": {
      if (input.timer !== "card") return answer(state, input);
      const { requestId: id } = input;
      return inSight(state) === id && state.asking[id] === undefined ? readCard(to(state), id, now) : to(state);
    }
    case "declined": {
      // A "Not now" that was already on its way when the card came back got through: the card goes.
      const id = input.requestId;
      const late = state.known[id] !== undefined && state.yes.leaving[id] === undefined;
      return late ? front(to(dismiss(state, id))) : answer(state, input);
    }
    case "accepted":
    case "failed":
    case "read":
    case "readAfter":
    case "joined":
    case "joinOver":
    case "joinRefused":
    case "close":
    case "cancel":
    case "callRead":
    case "ended":
      return answer(state, input);
    case "blocked": {
      // A yes to this person that is not through is walked away from, like "Cancel".
      const running = state.yes.answering;
      const left = running?.from === input.accountId
        ? answer(state, { type: "blockCancel", requestId: running.requestId, now })
        : to(state);
      // Forgotten, not dismissed: a block the server refuses lets their cards come back.
      const others = Object.entries(left.state.known).filter(([, known]) => known.request.requester !== input.accountId);
      const kept: AnswerState = { ...left.state, known: Object.fromEntries(others) };
      return front(to({ ...kept, blocked: [...kept.blocked, input.accountId] }, ...left.effects));
    }
    case "blockFailed":
      return to({ ...state, blocked: state.blocked.filter((id) => id !== input.accountId) }, { type: "readList" });
  }
}
