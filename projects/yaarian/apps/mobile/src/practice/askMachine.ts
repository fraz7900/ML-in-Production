import type { AccountId, LanguageCode, TalkPromptId, TalkRefusalCode, TalkRequest, TalkRequestCreate } from "@yaarian/shared";

import type { PracticeFailure } from "./practiceApi";

/**
 * The asker's side of a practice request (T-041 S7, plan 2.1): `next(state, input) -> { state, effects }`. No timer,
 * network or screen inside, and no state is changed in place. The runtime turns effects into requests and timers; a
 * timer set again replaces the one of the same name. This slice sends (rules 1 to 4).
 */

const KEY_LIFE_MS = 60_000;
const CREATES_PER_MINUTE = 6;
const PAUSES_MS = [2_000, 4_000, 8_000, 8_000] as const;
const BUSY_PAUSE_MS = 2_000;
const MIN_DELAY_MS = 2_000;
const MAX_DELAY_MS = 10_000;

export type AskTimer = "retry" | "keyOld" | "list";

export interface Choice {
  to: AccountId;
  /** Read from the open profile; no profile is read again at any end. */
  name: string;
  language: LanguageCode;
  promptId: TalkPromptId;
}

/** One tap on "Ask". */
interface Attempt extends Choice {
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
  unsureWhy: "lost" | "unreadable" | "retry";
  request: TalkRequest | null;
  refusal: TalkRefusalCode | "rate_limited" | "conflict" | "failed" | null;
  offline: boolean;
  reading: boolean;
  /** Every request this run has met, and when first. */
  seenAt: Readonly<Record<string, number>>;
  listTries: number;
  /** When each create of the last minute was sent. */
  creates: readonly number[];
}

export const ASK_IDLE = (me: AccountId): AskState => ({
  me, phase: "none", attempt: null, unsureWhy: "lost", request: null, refusal: null, offline: false, reading: false,
  seenAt: {}, listTries: 0, creates: [],
});

export type AskInput = { now: number } & (
  | ({ type: "ask"; key: string } & Choice)
  | { type: "reply"; of: "create"; request: TalkRequest }
  | { type: "failed"; of: "create" | "list"; failure: PracticeFailure }
  | { type: "list"; requests: readonly TalkRequest[] }
  | { type: "event"; request: TalkRequest }
  | { type: "timer"; timer: AskTimer }
  | { type: "retry"; key: string }
  | { type: "online" | "foreground" | "cancel" }
);

export type AskEffect =
  | { type: "post"; body: TalkRequestCreate }
  | { type: "readList" }
  | { type: "setTimer"; timer: AskTimer; delayMs: number };

export interface Step {
  state: AskState;
  effects: readonly AskEffect[];
}

const to = (state: AskState, ...effects: AskEffect[]): Step => ({ state, effects });
const after = (timer: AskTimer, delayMs: number): AskEffect => ({ type: "setTimer", timer, delayMs });
const clamp = (ms: number): number => Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, ms));
const pause = (tries: number): number => PAUSES_MS[Math.min(tries, PAUSES_MS.length - 1)]!;
const idle = (state: AskState): AskState => ({ ...state, phase: "none", attempt: null, request: null });

/** Old when the timer said so, when the clock says 60 s or more, and when the clock went backwards: then in doubt. */
function keyIsOld(attempt: Attempt, now: number): boolean {
  return attempt.old || (attempt.sentAt !== null && (now - attempt.sentAt >= KEY_LIFE_MS || now < attempt.sentAt));
}

/** Notes that this run has met the request. */
function meet(state: AskState, request: TalkRequest, now: number): AskState {
  return { ...state, seenAt: { [request.id]: now, ...state.seenAt } };
}

function post(state: AskState, now: number): Step {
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

const ending = (state: AskState): Step => to({ ...state, phase: "noCall" });

/** This tap's request is known for the first time. */
function adopt(state: AskState, request: TalkRequest): Step {
  const known: AskState = { ...state, request, offline: false, reading: false };
  if (request.status === "pending") return to({ ...known, phase: "waiting" });
  return request.status === "accepted" ? to({ ...known, phase: "joining" }) : ending(known);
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
    case "rate_limited":
      return refused(failure.kind);
    case "not_found":
    case "failed":
      return refused("failed");
  }
}

/** Rule 4. A request is this tap's only if it fits in every point and is the only one that does. */
function listed(state: AskState, requests: readonly TalkRequest[], now: number): Step {
  const attempt = state.attempt!;
  const fits = requests.filter((r) => r.requester === state.me && r.recipient === attempt.to && r.language === attempt.language &&
    r.promptId === attempt.promptId && !attempt.before.includes(r.id) && (r.status === "pending" || r.status === "accepted"));
  const answered: AskState = { ...state, reading: false, offline: false };
  if (fits.length === 1) return adopt(meet(answered, fits[0]!, now), fits[0]!);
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
    case "list":
      return phase === "unsure" && !reading ? to({ ...state, reading: true }, { type: "readList" }) : to(state);
  }
}

export function next(state: AskState, input: AskInput): Step {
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
      const met = meet(state, input.request, now);
      return phase === "sending" && attempt!.posting ? adopt(met, input.request) : to(met);
    }
    case "event":
      return to(meet(state, input.request, now));
    case "failed": {
      if (input.of === "create") return phase === "sending" && attempt!.posting ? createFailed(state, input.failure, now) : to(state);
      if (phase !== "unsure") return to(state);
      const offline = input.failure.kind === "no_answer";
      return to({ ...state, reading: false, offline, listTries: state.listTries + 1 }, after("list", pause(state.listTries)));
    }
    case "list":
      return phase === "unsure" ? listed(state, input.requests, now) : to(state);
    case "timer":
      return onTimer(state, input.timer, now);
    case "online":
    case "foreground":
      if (input.type === "online" && phase === "sending" && attempt!.sentAt !== null && !attempt!.posting) {
        return keyIsOld(attempt!, now) ? unsure(state, "lost") : post(state, now);
      }
      return onTimer(state, "list", now);
    case "retry": {
      const offered = phase === "notSent" || (phase === "refused" && state.refusal === "rate_limited");
      if (!offered) return to(state);
      const again = { ...state, refusal: null, attempt: { ...attempt!, nextKey: input.key, repeatedBusy: false } };
      return keyIsOld(attempt!, now) ? unsure(again, "retry") : post({ ...again, phase: "sending" }, now);
    }
    // "Close" at an ending. "Cancel" while sending or waiting does nothing yet (P3c).
    case "cancel":
      return phase === "noCall" || phase === "refused" ? to(idle(state)) : to(state);
  }
}
