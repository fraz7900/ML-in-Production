import type { AccountId, LanguageCode, TalkPromptId, TalkRefusalCode, TalkRequest, TalkRequestCreate } from "@yaarian/shared";

import { cancelOpen, fitting, idle, leave, onLeaving, type Leaving } from "./askLeaving";
import type { PracticeFailure } from "./practiceApi";

/**
 * The asker's side of a practice request (T-041 S7, plan 2.1): `next(state, input) -> { state, effects }`. No timer,
 * network or screen inside, and no state is changed in place. The runtime turns effects into requests and timers; a
 * timer set again replaces the one of the same name. Sending and waiting are here (rules 1 to 8 and 11), a request
 * walked away from is in `askLeaving.ts` (rules 9, 10 and 12).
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

/** The phone's call apart from this request's own: none, a friend's ring not yet answered, or a call. */
export type CallSlotState = "free" | "ringing" | "talking";
export type AskTimer = "retry" | "keyOld" | "read" | "list" | "slot" | "leave";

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
  /** The request ids this run had met before the tap: none of them is this tap's. */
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
  /** When each create of the last minute was sent. */
  creates: readonly number[];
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
  joinTried: [],
});

export type AskInput = { now: number } & (
  | ({ type: "ask"; key: string } & Choice)
  | { type: "reply"; of: "create" | "read" | "cancel"; request: TalkRequest }
  | { type: "failed"; of: "create" | "read" | "list" | "cancel"; failure: PracticeFailure }
  | { type: "blocked"; accountId: AccountId }
  | { type: "list"; requests: readonly TalkRequest[] }
  | { type: "event"; request: TalkRequest }
  | { type: "timer"; timer: AskTimer }
  | { type: "retry"; key: string }
  | { type: "callSlot"; slot: CallSlotState }
  | { type: "joined" | "joinRefused"; callId: string }
  /** `cancel` is "Cancel" while sending or waiting and "Close" at an ending; `cancelOpen` is "Cancel it". */
  | { type: "online" | "foreground" | "cancel" | "cancelOpen" }
);

export type AskEffect =
  | { type: "post"; body: TalkRequestCreate }
  | { type: "readOne"; requestId: string }
  | { type: "readList" }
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
  // A clock set back must not keep the app from ever sending again.
  const creates = state.creates.map((at) => Math.min(at, now)).filter((at) => now - at < KEY_LIFE_MS);
  if (creates.length >= CREATES_PER_MINUTE) return to({ ...state, creates }, after("retry", clamp(creates[0]! + KEY_LIFE_MS - now)));
  const { to: recipient, language, promptId, key } = attempt;
  const sent: AskState = { ...state, creates: [...creates, now], attempt: { ...attempt, posting: true, sentAt: attempt.sentAt ?? now } };
  const body: TalkRequestCreate = { kind: "practice", to: recipient, language, promptId, idempotencyKey: key };
  return to(sent, { type: "post", body }, ...(attempt.sentAt === null ? [after("keyOld", KEY_LIFE_MS)] : []));
}

const unsure = (state: AskState, unsureWhy: AskState["unsureWhy"]): Step =>
  to({ ...state, phase: "unsure", unsureWhy, reading: true, listTries: 0 }, { type: "readList" });

/** The usual ending, unless A is in a call: after that call nothing is said (question 2a). */
function ending(state: AskState): Step {
  return to(state.slot === "talking" ? idle(state) : { ...state, phase: "noCall", underRing: state.slot === "ringing" });
}

function tryJoin(state: AskState): Step {
  const { id, callId } = state.request!;
  if (state.slot !== "free") return to({ ...state, joinSent: false }, after("slot", SLOT_WAIT_MS));
  const { to: recipient, name } = state.attempt!;
  return to({ ...state, joinSent: true, joinTried: [...state.joinTried, id] },
    { type: "join", callId: callId!, requestId: id, to: recipient, name });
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

function createFailed(state: AskState, failure: PracticeFailure, now: number): Step {
  const attempt = { ...state.attempt!, posting: false };
  const old = keyIsOld(attempt, now);
  const failed: AskState = { ...state, attempt, offline: failure.kind === "no_answer" };
  const refused = (refusal: AskState["refusal"]): Step => to({ ...failed, phase: "refused", refusal });
  switch (failure.kind) {
    case "no_answer":
      if (old) return unsure(failed, "lost");
      return to({ ...failed, attempt: { ...attempt, lost: attempt.lost + 1 } }, after("retry", pause(attempt.lost)));
    case "server":
      if (old) return unsure(failed, "lost");
      if (attempt.repeatedBusy) return to({ ...failed, phase: "notSent" });
      return to({ ...failed, attempt: { ...attempt, repeatedBusy: true } }, after("retry", BUSY_PAUSE_MS));
    case "unreadable":
      return unsure(failed, "unreadable");
    case "refused":
      return refused(failure.word);
    case "conflict":
      return unsure(failed, "conflict");
    case "rate_limited":
      return refused(failure.kind);
    case "not_found":
    case "failed":
      return refused("failed");
  }
}

/** Rule 11: what stands in the way of a create that met a 409 `conflict`. Nothing found here is joined. */
function conflicted(state: AskState, requests: readonly TalkRequest[]): Step {
  const pending = requests.filter((r) => r.status === "pending");
  // Their request to me: the card for it is the other machine's.
  if (pending.some((r) => r.requester === state.attempt!.to && r.recipient === state.me)) return to(idle(state));
  const open = pending.find((r) => r.requester === state.me) ?? null;
  return to({ ...state, phase: "refused", refusal: open === null ? "conflict" : "open_request", request: open });
}

/** Rule 4. A request is this tap's only if it fits in every point and is the only one that does. */
function listed(state: AskState, requests: readonly TalkRequest[], now: number): Step {
  const attempt = state.attempt!;
  const answered: AskState = { ...state, reading: false, offline: false };
  if (state.unsureWhy === "conflict") return conflicted(answered, requests);
  const fits = fitting(state.me, attempt, requests);
  if (fits.length === 1) {
    const [met, request] = meet(answered, fits[0]!, now);
    return adopt(met, request);
  }
  if (state.unsureWhy === "lost") return to({ ...answered, phase: "notSent" });
  if (state.unsureWhy === "unreadable") return ending(answered);
  const fresh = { ...attempt, key: attempt.nextKey, sentAt: null, old: false, lost: 0, repeatedBusy: false };
  return post({ ...answered, phase: "sending", attempt: fresh }, now);
}

function onTimer(state: AskState, timer: AskTimer, now: number): Step {
  const { phase, attempt, reading } = state;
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
      return phase === "waiting" && !reading ? to({ ...state, reading: true }, { type: "readOne", requestId: state.request!.id }) : to(state);
    case "list":
      return phase === "unsure" && !reading ? to({ ...state, reading: true }, { type: "readList" }) : to(state);
    case "slot":
      return phase === "joining" && !state.joinSent ? ending(state) : to(state);
    case "leave":
      return to(state);
  }
}

function onSlot(state: AskState, slot: CallSlotState): Step {
  const changed: AskState = { ...state, slot, underRing: slot === "free" ? false : state.underRing };
  if (slot === "talking" && state.underRing) return to(idle(changed));
  if (state.phase !== "joining") return to(changed);
  if (slot === "free") return state.joinSent ? to(changed) : tryJoin(changed);
  // The join did not happen: the phone turned busy first.
  return state.joinSent ? to({ ...changed, joinSent: false }, after("slot", SLOT_WAIT_MS)) : to(changed);
}

export function next(state: AskState, input: AskInput): Step {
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
      if (phase !== "none" && phase !== "noCall" && phase !== "refused") return to(state);
      const { to: recipient, name, language, promptId, key } = input;
      const fresh: Attempt = { to: recipient, name, language, promptId, key, nextKey: key, sentAt: null, old: false,
        posting: false, lost: 0, repeatedBusy: false, before: Object.keys(state.seenAt) };
      return post({ ...idle(state), phase: "sending", attempt: fresh, refusal: null, offline: false, reading: false }, now);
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
      if (input.of === "cancel" || phase !== "waiting") return to(state);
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
    case "joinRefused":
      if (phase !== "joining" || state.request?.callId !== input.callId) return to(state);
      return input.type === "joined" ? to(idle(state)) : ending(state);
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
