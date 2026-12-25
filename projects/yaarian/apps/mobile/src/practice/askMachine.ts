import type { AccountId, LanguageCode, TalkPromptId, TalkRefusalCode, TalkRequest, TalkRequestCreate } from "@yaarian/shared";

import { cancelOpen, end, fitting, idle, leave, onLeaving, readList, readOne, sameTap, type Leaving } from "./askLeaving";
import type { PracticeFailure } from "./practiceApi";

/**
 * The asker's side of a practice request (T-041 S7, plan 2.1): `next(state, input) -> { state, effects }`. No timer,
 * network or screen inside, and no state is changed in place. Sending and waiting are here (rules 1 to 8 and 11), a
 * request walked away from is in `askLeaving.ts` (rules 9, 10 and 12).
 *
 * WHAT THE RUNTIME (P4) MUST KEEP:
 * 1. Each `post`, `readOne`, `readList` and `cancelRequest` gets exactly one answer (`reply`, `list` or `failed`), also
 *    after "Cancel". Each `endCall` gets exactly one `ended`: at any answer or failure of "End", at the latest after 10 s.
 * 2. One timer for each name (`join`, `over`, `quota0` to `quota5` too): a new one replaces the old, a late one does no
 *    harm. They run on when the screen is closed.
 * 3. `failed` names its effect in `of`; a read or cancel carries its `requestId`; an answer to `readOne` or `readList`
 *    carries its `asked`.
 * 4. After `joinPractice` returned true it gives exactly one of `joined` and `joinOver` (over, never connected, for
 *    whatever reason), and before `joinOver` has sent "End" itself where one is needed: `joinOver` sends none here.
 *    Either word may come before `joinPractice` has returned, also when the join ends before; report `talking` before
 *    `joined`. `silent` after a block and after the person's own "End call" while connecting. With neither word the
 *    timer `join` (25 s) sends "End", once.
 * 5. `joinPractice` false because the phone is busy: try again for up to 10 s when the slot is free (a refusal with a
 *    free slot: after a pause of 1 s), then send "End" once and give `joinOver`.
 * 6. `endCall` stops a join still being tried. At "Cancel" or a block during a join the slot is taken back without
 *    another "End" from the controller and without an ended screen.
 * 7. `now` is the wall clock in ms. It dates keys and requests; the limit of creates is counted by timers.
 * 8. The effects of one step go out in their order. What must wait (a new POST for the old request and its "End") waits
 *    in here: the runtime keeps no queue.
 * 9. A list that shows the other person's request (after a 409) goes to the asked person's machine too.
 * 10. At sign-out wait up to 5 s for an open POST and cancel what it tells; then drop state and timers and feed nothing.
 * 11. Question 16 (leaving the app, not answered): there is no input for it, so the request stays open (answer a).
 */

const KEY_LIFE_MS = 60_000;
const CREATES_PER_MINUTE = 6;
const PAUSES_MS = [2_000, 4_000, 8_000, 8_000] as const;
const BUSY_PAUSE_MS = 2_000;
const FIRST_READ_MS = 5_000;
const MIN_DELAY_MS = 2_000;
const MAX_DELAY_MS = 10_000;
const AFTER_END_FAST_READS = 10;
const SLOT_WAIT_MS = 10_000;
/** The safety net for a join that gets neither word. */
const JOIN_WAIT_MS = 25_000;
/** After `joinOver` the server may not have heard the "End" yet. */
const JUST_OVER_MS = 10_000;

/** The phone's call apart from this request's own: none, a friend's ring not yet answered, or a call. */
export type CallSlotState = "free" | "ringing" | "talking";
export type AskTimer = "retry" | "keyOld" | "read" | "list" | "slot" | "leave" | "join" | "over" | "unsure" | `quota${number}`;

export interface Choice {
  to: AccountId;
  /** Read from the open profile; no profile is read again at any end. */
  name: string;
  language: LanguageCode;
  promptId: TalkPromptId;
}

/** One tap on "Ask". */
export interface Attempt extends Choice {
  key: string;
  /** Given by "Try again"; used only once the list shows that the old key's request is not there. */
  nextKey: string;
  sentAt: number | null;
  old: boolean;
  posting: boolean;
  lost: number;
  repeatedBusy: boolean;
  repeatedConflict: boolean;
  /** A POST of this key got no clear answer (none, 5xx, unreadable): only then can a request of a list be its own. */
  unclear: boolean;
  /** The request ids this run had met at the last POST before an unclear one: none of them is this tap's. */
  before: readonly string[];
}

export interface AskState {
  me: AccountId;
  phase: "none" | "sending" | "unsure" | "waiting" | "notSent" | "refused" | "noCall" | "joining";
  attempt: Attempt | null;
  /** Why the list is being read in `unsure`: it decides what an empty list means. */
  unsureWhy: "lost" | "unreadable" | "retry" | "conflict";
  request: TalkRequest | null;
  /** `open_request`: A's own request that this run did not send is open; `request` is it. */
  refusal: TalkRefusalCode | "rate_limited" | "conflict" | "open_request" | "failed" | null;
  leaving: Leaving | null;
  offline: boolean;
  reading: boolean;
  /** Every request this run has met, and when first: the length of one is counted from then. */
  seenAt: Readonly<Record<string, number>>;
  /** A final word stays (rule 7). */
  finals: Readonly<Record<string, TalkRequest>>;
  afterEndReads: number;
  listTries: number;
  /** The taken ones of the creates a minute: each is free again when its own timer of a minute says so. */
  creates: readonly number[];
  /** `online` or `foreground` came while something hung: if that fails for no answer, it is repeated at once. */
  woken: boolean;
  /** The number of the last `readOne` or `readList`: only its answer counts. "Cancel" takes a new one. */
  asked: number;
  /** A join ended less than 10 s ago. */
  justOver: boolean;
  slot: CallSlotState;
  /** The ending came under a ring: if that ring is accepted, it is never shown. */
  underRing: boolean;
  joinSent: boolean;
  /** Each request is joined once, whatever is said of it later. */
  joinTried: readonly string[];
}

export const ASK_IDLE = (me: AccountId): AskState => ({
  me, phase: "none", attempt: null, unsureWhy: "lost", request: null, refusal: null, leaving: null, offline: false, reading: false,
  seenAt: {}, finals: {}, afterEndReads: 0, listTries: 0, creates: [], slot: "free", underRing: false, joinSent: false,
  joinTried: [], woken: false, asked: 0, justOver: false,
});

export type AskInput = { now: number } & (
  | ({ type: "ask"; key: string } & Choice)
  | { type: "reply"; of: "create" | "cancel"; request: TalkRequest }
  | { type: "reply"; of: "read"; asked: number; request: TalkRequest }
  | { type: "failed"; of: "create"; failure: PracticeFailure }
  | { type: "failed"; of: "list"; asked: number; failure: PracticeFailure }
  | { type: "failed"; of: "read"; asked: number; requestId: string; failure: PracticeFailure }
  | { type: "failed"; of: "cancel"; requestId: string; failure: PracticeFailure }
  | { type: "blocked"; accountId: AccountId }
  | { type: "list"; asked: number; requests: readonly TalkRequest[] }
  | { type: "event"; request: TalkRequest }
  | { type: "timer"; timer: AskTimer }
  | { type: "retry"; key: string }
  | { type: "callSlot"; slot: CallSlotState }
  | { type: "joined"; callId: string }
  | { type: "joinOver"; callId: string; silent: boolean }
  /** "End" has its answer: 200, 503, or none after 10 s. */
  | { type: "ended"; callId: string }
  /** `cancel` is "Cancel" while sending or waiting and "Close" at an ending; `cancelOpen` is "Cancel it". */
  | { type: "online" | "foreground" | "cancel" | "cancelOpen" }
);

export type AskEffect =
  | { type: "post"; body: TalkRequestCreate }
  | { type: "readOne"; requestId: string; asked: number }
  | { type: "readList"; asked: number }
  /** I asked a person whose request to me is open: the other machine draws that card (rule 11). */
  | { type: "askedTheirs"; request: TalkRequest }
  | { type: "cancelRequest"; requestId: string }
  | { type: "endCall"; callId: string }
  | { type: "join";callId: string; requestId: string; to: AccountId; name: string }
  | { type: "setTimer"; timer: AskTimer; delayMs: number };

export interface Step {
  state: AskState;
  effects: readonly AskEffect[];
}

const to = (state: AskState, ...effects: AskEffect[]): Step => ({ state, effects });
const after = (timer: AskTimer, delayMs: number): AskEffect => ({ type: "setTimer", timer, delayMs });
const clamp = (ms: number): number => Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, ms));
const pause = (tries: number): number => PAUSES_MS[Math.min(tries, PAUSES_MS.length - 1)]!;

/** Old when the timer said so, when the clock says 60 s or more, and when the clock went backwards: then in doubt. */
function keyIsOld(attempt: Attempt, now: number): boolean {
  return attempt.old || (attempt.sentAt !== null && (now - attempt.sentAt >= KEY_LIFE_MS || now < attempt.sentAt));
}

/** The request as this run knows it, after `request` has been heard. */
function meet(state: AskState, request: TalkRequest, now: number): [AskState, TalkRequest] {
  const final = state.finals[request.id] ?? (request.status === "pending" ? undefined : request);
  const met: AskState = {
    ...state,
    seenAt: { [request.id]: now, ...state.seenAt },
    finals: final === undefined ? state.finals : { ...state.finals, [request.id]: final },
  };
  return [met, final ?? request];
}

function post(state: AskState, now: number): Step {
  // It would meet A's own open request: it waits until the one walked away from is settled (rule 9).
  if (state.leaving !== null) return to(state);
  const attempt = state.attempt!;
  // Counted by timers, not by the clock: a clock that jumps must not lift the limit.
  const free = Array.from({ length: CREATES_PER_MINUTE }, (_, n) => n).find((n) => !state.creates.includes(n));
  if (free === undefined) return to(state, after("retry", MAX_DELAY_MS));
  const { to: recipient, language, promptId, key } = attempt;
  const first = attempt.sentAt === null;
  // While every POST was clearly refused, what has been met by now is not this tap's either.
  const before = attempt.unclear ? attempt.before : Object.keys(state.seenAt);
  const sent: AskState = { ...state, creates: [...state.creates, free], attempt: { ...attempt, before, posting: true, sentAt: attempt.sentAt ?? now } };
  const body: TalkRequestCreate = { kind: "practice", to: recipient, language, promptId, idempotencyKey: key };
  return to(sent, { type: "post", body }, after(`quota${free}`, KEY_LIFE_MS), ...(first ? [after("keyOld", KEY_LIFE_MS)] : []));
}

const unsure = (state: AskState, unsureWhy: AskState["unsureWhy"]): Step =>
  readList({ ...state, phase: "unsure", unsureWhy, reading: true, listTries: 0 });

/** The usual ending, unless A is in a call: after that call nothing is said (question 2a). */
function ending(state: AskState): Step {
  return to(state.slot === "talking" ? idle(state) : { ...state, phase: "noCall", underRing: state.slot === "ringing" });
}

function tryJoin(state: AskState): Step {
  const { id, callId } = state.request!;
  if (state.slot !== "free") return to({ ...state, joinSent: false }, after("slot", SLOT_WAIT_MS));
  const { to: recipient, name } = state.attempt!;
  return to({ ...state, joinSent: true, joinTried: [...state.joinTried, id] },
    { type: "join", callId: callId!, requestId: id, to: recipient, name }, after("join", JOIN_WAIT_MS));
}

/** What a word about the current request does. */
function follow(state: AskState, request: TalkRequest): Step {
  if (request.status === "accepted") {
    const open = (state.phase === "waiting" || state.phase === "noCall") && !state.joinTried.includes(request.id);
    return open ? tryJoin({ ...state, phase: "joining", request }) : to(state);
  }
  return request.status !== "pending" && state.phase === "waiting" ? ending({ ...state, request }) : to(state);
}

/** This tap's request is known for the first time. */
function adopt(state: AskState, request: TalkRequest): Step {
  const waiting: AskState = { ...state, phase: "waiting", request, offline: false, reading: false, afterEndReads: 0 };
  return request.status === "pending" ? to(waiting, after("read", FIRST_READ_MS)) : follow(waiting, request);
}

/** Rule 5. The clock only decides how often to read; it never ends a request (rule 6). */
function nextRead(state: AskState, now: number): Step {
  const { id, createdAt, expiresAt } = state.request!;
  const untilOver = Date.parse(expiresAt) - Date.parse(createdAt) + MIN_DELAY_MS - (now - state.seenAt[id]!);
  if (untilOver > 0) return to(state, after("read", clamp(untilOver)));
  const delay = state.afterEndReads < AFTER_END_FAST_READS ? MIN_DELAY_MS : MAX_DELAY_MS;
  return to({ ...state, afterEndReads: state.afterEndReads + 1 }, after("read", delay));
}

/** The phases in which a tap on "Ask" is taken. */
export const takesAsk = (phase: AskState["phase"]): boolean => phase === "none" || phase === "noCall" || phase === "refused";
/** The phases that show an ending, with its "Close". */
export const isEnding = (phase: AskState["phase"]): boolean => phase === "noCall" || phase === "refused" || phase === "notSent";

function createFailed(state: AskState, failure: PracticeFailure, now: number): Step {
  const unclear = failure.kind === "no_answer" || failure.kind === "server" || failure.kind === "unreadable";
  // The server looks for the key before these refusals, so after 503s alone (no reply lost, which may still be on its
  // way) they prove that nothing is stored. A 429 does not: the rate limit answers before the key is looked for.
  const proven = (failure.kind === "conflict" || failure.kind === "refused") && state.attempt!.lost === 0;
  const attempt = { ...state.attempt!, posting: false, unclear: !proven && (state.attempt!.unclear || unclear) };
  const old = keyIsOld(attempt, now);
  const failed: AskState = { ...state, attempt, offline: failure.kind === "no_answer" };
  const refused = (refusal: AskState["refusal"]): Step => to({ ...failed, phase: "refused", refusal });
  switch (failure.kind) {
    case "no_answer":
      if (old) return unsure(failed, "lost");
      return to({ ...failed, attempt: { ...attempt, lost: attempt.lost + 1 } }, after("retry", pause(attempt.lost)));
    case "server":
      if (old) return unsure(failed, "lost");
      // After a POST without an answer only the list can say "not sent".
      if (attempt.repeatedBusy) return unsure(failed, "lost");
      return to({ ...failed, attempt: { ...attempt, repeatedBusy: true } }, after("retry", BUSY_PAUSE_MS));
    case "unreadable":
      return unsure(failed, "unreadable");
    case "refused":
      return refused(failure.word);
    case "conflict":
      // I am in a call: nothing is to be said about this request, now or afterwards.
      if (state.slot === "talking") return to(idle(failed));
      // It may be the call whose join has just failed: once more, before anything is said.
      if (state.justOver && !attempt.repeatedConflict) {
        return to({ ...failed, attempt: { ...attempt, repeatedConflict: true } }, after("retry", BUSY_PAUSE_MS));
      }
      return unsure(failed, "conflict");
    case "rate_limited":
      return attempt.unclear ? unsure(failed, "lost") : refused(failure.kind);
    case "not_found":
    case "failed":
      return refused("failed");
  }
}

/** Rule 11: what stands in the way of a create that met a 409 `conflict`. Nothing found here is joined. */
function conflicted(state: AskState, requests: readonly TalkRequest[]): Step {
  const pending = requests.filter((r) => r.status === "pending");
  // Their request to me: the card for it is the other machine's, which is told, in case I had put it away (2417).
  const theirs = pending.find((r) => r.requester === state.attempt!.to && r.recipient === state.me);
  if (theirs !== undefined) return to(idle(state), { type: "askedTheirs", request: theirs });
  const open = pending.find((r) => r.requester === state.me) ?? null;
  return to({ ...state, phase: "refused", refusal: open === null ? "conflict" : "open_request", request: open });
}

/** Rule 4. A request is this tap's only if it fits in every point and is the only one that does. */
function listed(state: AskState, requests: readonly TalkRequest[], now: number): Step {
  const attempt = state.attempt!;
  const answered: AskState = { ...state, reading: false, offline: false };
  if (state.unsureWhy === "conflict") return conflicted(answered, requests);
  const fits = attempt.unclear ? fitting(state.me, attempt, requests) : [];
  if (fits.length === 1) {
    const [met, request] = meet(answered, fits[0]!, now);
    return adopt(met, request);
  }
  if (state.unsureWhy === "lost") {
    // A request of this tap's that is known to have ended was sent: "not sent" would not be true.
    const over = attempt.unclear && Object.values(answered.finals).some((r) => sameTap(state.me, attempt, r));
    return over ? ending(answered) : to({ ...answered, phase: "notSent" });
  }
  if (state.unsureWhy === "unreadable") return ending(answered);
  const fresh = { ...attempt, key: attempt.nextKey, sentAt: null, old: false, lost: 0, repeatedBusy: false, unclear: false };
  return post({ ...answered, phase: "sending", attempt: fresh }, now);
}

function onTimer(state: AskState, timer: AskTimer, now: number): Step {
  const { phase, attempt, reading } = state;
  if (timer.startsWith("quota")) return to({ ...state, creates: state.creates.filter((n) => `quota${n}` !== timer) });
  switch (timer) {
    case "retry":
    case "keyOld": {
      if (attempt === null) return to(state);
      // Never sent: the limit a minute held the first one back.
      if (attempt.sentAt === null) return timer === "retry" && phase === "sending" ? post(state, now) : to(state);
      const known = timer === "keyOld" ? { ...state, attempt: { ...attempt, old: true } } : state;
      if (phase !== "sending" || attempt.posting) return to(known);
      if (keyIsOld(known.attempt!, now)) return unsure(known, "lost");
      return timer === "retry" ? post(known, now) : to(known);
    }
    case "read":
      return phase === "waiting" && !reading ? readOne({ ...state, reading: true }, state.request!.id) : to(state);
    case "list":
      return phase === "unsure" && !reading ? readList({ ...state, reading: true }) : to(state);
    case "slot":
      // The phone stayed busy: the call is ended, once, so that the other person does not wait alone.
      if (phase !== "joining" || state.joinSent) return to(state);
      // Written down as tried: a later word `accepted` must not start it again (F-T-041-2608).
      return end(ending({ ...state, joinTried: [...state.joinTried, state.request!.id] }).state, state.request!.callId!, now);
    case "join": {
      if (phase !== "joining" || !state.joinSent) return to(state);
      // This run sent the request and never joined: the call is ended, once.
      return end(ending(state).state, state.request!.callId!, now);
    }
    case "over":
      return to({ ...state, justOver: false });
    case "unsure":
      // The list cannot be read either (F-T-041-2609). Not after an unreadable success: that request exists.
      return phase === "unsure" && state.unsureWhy !== "unreadable" ? to({ ...state, phase: "notSent" }) : to(state);
    default:
      return to(state);
  }
}

function onSlot(state: AskState, slot: CallSlotState): Step {
  const changed: AskState = { ...state, slot, underRing: slot === "free" ? false : state.underRing };
  if (slot === "talking" && state.underRing) return to(idle(changed));
  // A join once sent is not sent again: its own end decides.
  return state.phase === "joining" && !state.joinSent && slot === "free" ? tryJoin(changed) : to(changed);
}

export function next(state: AskState, input: AskInput): Step {
  const known = remember(state, input);
  return wake(input, route(known, input));
}

/** Every id a reply, an event or a list names is remembered, whoever it is for, also while leaving. */
function remember(state: AskState, input: AskInput): AskState {
  const heard = input.type === "list" ? input.requests : input.type === "reply" || input.type === "event" ? [input.request] : [];
  return heard.reduce((known, request) => meet(known, request, input.now)[0], state);
}

const asks = (effects: readonly AskEffect[]): boolean => effects.some((e) => e.type !== "setTimer");

/** `online` and `foreground` are not lost while something hangs: its pause after no answer is then skipped. */
function wake(input: AskInput, step: Step): Step {
  const { state, effects } = step;
  if ((input.type === "online" || input.type === "foreground") && !asks(effects)) {
    // Every request clears it, so it counts only for one that hangs now.
    return to({ ...state, woken: true }, ...effects);
  }
  if (!state.woken) return step;
  const paused = effects.find((e): e is Extract<AskEffect, { type: "setTimer" }> => e.type === "setTimer");
  if (input.type === "failed" && input.failure.kind === "no_answer" && !asks(effects) && paused !== undefined) {
    return route({ ...state, woken: false }, { type: "timer", timer: paused.timer, now: input.now });
  }
  return asks(effects) ? to({ ...state, woken: false }, ...effects) : step;
}

function route(state: AskState, input: AskInput): Step {
  // An answer to an earlier question says nothing about what came after it (its ids are remembered all the same).
  if ("asked" in input && input.asked !== state.asked) return to(state);
  const left = state.leaving === null ? null : onLeaving(state, input);
  if (left === null) return current(state, input);
  const waiting = left.state.phase === "sending" && left.state.attempt!.sentAt === null;
  if (left.state.leaving !== null || !waiting) return left;
  // The old request is settled: the tap that waited for it is sent now.
  const sent = post(left.state, input.now);
  return { state: sent.state, effects: [...left.effects, ...sent.effects] };
}

/** An input about the current tap, not about a request left behind. */
function current(state: AskState, input: AskInput): Step {
  const { now } = input;
  const { phase, attempt } = state;
  switch (input.type) {
    case "ask": {
      if (!takesAsk(phase)) return to(state);
      const { to: recipient, name, language, promptId, key } = input;
      const fresh: Attempt = { to: recipient, name, language, promptId, key, nextKey: key, sentAt: null, old: false,
        posting: false, lost: 0, repeatedBusy: false, repeatedConflict: false, unclear: false, before: [] };
      // A tap that waits for the old request says what that one's last try said.
      const offline = state.leaving !== null && state.offline;
      return post({ ...idle(state), phase: "sending", attempt: fresh, refusal: null, offline, reading: false }, now);
    }
    case "reply": {
      const [met, request] = meet(state, input.request, now);
      if (input.of === "create") return phase === "sending" && attempt!.posting ? adopt(met, request) : to(met);
      // A late answer to a cancel says nothing about the current tap.
      if (input.of === "cancel" || request.id !== state.request?.id) return to(met);
      const followed = follow({ ...met, reading: false, offline: false }, request);
      return followed.state.phase === "waiting" ? nextRead(followed.state, now) : followed;
    }
    case "event": {
      const [met, request] = meet(state, input.request, now);
      return request.id === state.request?.id ? follow(met, request) : to(met);
    }
    case "failed":
      if (input.of === "create") return phase === "sending" && attempt!.posting ? createFailed(state, input.failure, now) : to(state);
      if (input.of === "list") {
        if (phase !== "unsure") return to(state);
        const offline = input.failure.kind === "no_answer";
        return to({ ...state, reading: false, offline, listTries: state.listTries + 1 }, after("list", pause(state.listTries)));
      }
      if (input.of !== "read" || phase !== "waiting" || input.requestId !== state.request!.id) return to(state);
      if (input.failure.kind === "not_found") return ending({ ...state, reading: false });
      return nextRead({ ...state, reading: false, offline: input.failure.kind === "no_answer" }, now);
    case "list":
      return phase === "unsure" ? listed(state, input.requests, now) : to(state);
    case "timer":
      return onTimer(state, input.timer, now);
    case "online":
    case "foreground":
      if (input.type === "online" && phase === "sending" && attempt!.sentAt !== null && !attempt!.posting) {
        return keyIsOld(attempt!, now) ? unsure(state, "lost") : post(state, now);
      }
      return onTimer(state, phase === "unsure" ? "list" : "read", now);
    case "retry": {
      const offered = phase === "notSent" || (phase === "refused" && state.refusal === "rate_limited");
      if (!offered) return to(state);
      const again = { ...state, refusal: null, attempt: { ...attempt!, nextKey: input.key, repeatedBusy: false } };
      return keyIsOld(attempt!, now) ? unsure(again, "retry") : post({ ...again, phase: "sending" }, now);
    }
    case "callSlot":
      return onSlot(state, input.slot);
    case "joined":
    case "joinOver": {
      if (phase !== "joining" || state.request?.callId !== input.callId) return to(state);
      if (input.type === "joined") return to(idle(state));
      const done = input.silent ? idle(state) : ending(state).state;
      return to({ ...done, justOver: true }, after("over", JUST_OVER_MS));
    }
    case "ended":
      return to(state);
    case "cancel":
      return leave(state, now);
    case "cancelOpen":
      return phase === "refused" && state.refusal === "open_request" ? cancelOpen(state, now) : to(state);
    case "blocked": {
      if (attempt?.to !== input.accountId) return to(state);
      return leave(state, now);
    }
  }
}
