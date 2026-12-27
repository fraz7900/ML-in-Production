import { z } from "zod";

import { callRingEligibility, CallIneligibleReason, CallRingFacts, roomTokenEligibility, RoomTokenFacts } from "./calls.js";
import { AccountId, CallId, opaqueId, UtcTimestamp, utcMillis } from "./common.js";
import { LanguageCode } from "./profiles.js";

/**
 * Calls between two people who are not friends (PROJECT.md "exactly three kinds", D-250; tasks/T-041.md).
 *
 * The asker picks one specific person and sends a `TalkRequest` with a fixed prompt. Only that person can accept, and
 * accepting uses the request up for exactly one call. Nothing rings and no room token exists before that. Neither a
 * request nor a call gives any right to chat. Friend calls (calls.ts) are unchanged.
 */

/** `open` (open-to-talk) is reserved: `callEligibility` refuses it until its own task is built. */
export const CallKind = z.enum(["friend", "practice", "open"]);
export type CallKind = z.infer<typeof CallKind>;

/**
 * `join` covers every `participant_joined` event of the room, also the one after a drop: there is no separate stage for a
 * rejoin. A connection that resumes without that event is not checked at all, so ending a call must delete its room.
 */
export const CallStage = z.enum(["request", "accept", "ring", "token", "join"]);
export type CallStage = z.infer<typeof CallStage>;

/**
 * Default time a request stays open. The server stamps it into `expiresAt`; `expiresAt` minus `createdAt` is the length. A
 * client starts ONE countdown of that length when it first learns of a request, does not start it again when it reads the
 * request once more, and never compares `expiresAt` with the phone's clock. Only the server's word ends a request.
 */
export const TALK_REQUEST_TTL_SECONDS = 60;
export const MAX_TALK_REQUEST_TTL_SECONDS = 300;
/** Default length of a practice call. The server stamps it into `endsAt`. */
export const PRACTICE_CALL_MINUTES = 30;
export const MAX_PRACTICE_CALL_MINUTES = 60;

export const TalkRequestId = opaqueId("treq");
export type TalkRequestId = z.infer<typeof TalkRequestId>;

/** Closed list: a request never carries free text. `{language}` is the only placeholder, filled by the app. */
export const TALK_PROMPTS = {
  practice_together: "Would you like to practise speaking {language} together?",
  practice_beginner: "I am a beginner in {language}. Would you practise with me?",
  practice_short: "Do you have a few minutes to practise {language}?",
} as const;
export type TalkPromptId = keyof typeof TALK_PROMPTS;
export const TalkPromptId = z.enum(Object.keys(TALK_PROMPTS) as [TalkPromptId, ...TalkPromptId[]]);

const requestChoice = { kind: z.literal("practice"), language: LanguageCode, promptId: TalkPromptId };

/**
 * `POST /v1/talk-requests`. The key belongs to the signed-in requester. Sending it again with the same choice (person, kind,
 * language, prompt) returns the same request, as it is now; with a different choice it is a 409 `conflict`, never a request to
 * somebody else. This holds as long as the server keeps the request: at least 24 hours after `createdAt`. After that the same
 * key makes a new request. So a client throws its key away 60 seconds after it first sent it, with or without a reply, and
 * then reads its list of requests instead of repeating.
 */
export const TalkRequestCreate = z.strictObject({ ...requestChoice, to: AccountId, idempotencyKey: z.uuidv4() });
export type TalkRequestCreate = z.infer<typeof TalkRequestCreate>;

/**
 * `cancelled` is only ever the asker's own act. Everything else that ends a request without a call is `closed`, for both
 * people: declined, expired, blocked, busy, switched off, or withdrawn by the server because one of them entered another
 * call. The word names no cause. Its timing still shows something (closed early means it was not simply missed), and no
 * text in the app may claim more. The server stores the real cause for itself, apart from the asker's own cancel, and shows
 * a request that it withdrew as `closed`.
 *
 * If the requester cannot see the other person's profile, or the language is not in it, the refusal is always 409
 * `not_available`, whatever the reason. If the profile is visible but the other person cannot or does not want to be asked
 * now, the server stores the request, never shows it to them, and lets it run out: the requester reads `pending`, then
 * `closed`, as after no answer.
 */
export const TalkRequestStatus = z.enum(["pending", "accepted", "cancelled", "closed"]);
export type TalkRequestStatus = z.infer<typeof TalkRequestStatus>;

/**
 * The fixed codes of the talk routes, in the body `{ error }` with status 409, for the two limits 429. `not_available` is
 * about the other person and never says why. The other four are about the person who acts. `practice_off` means switched
 * off or barred, and does not say which. The server's error type, its log and the app's decoder take the codes from here.
 */
export const TalkRefusalCode = z.enum(["not_available", "email_not_confirmed", "practice_off", "day_limit", "person_limit"]);
export type TalkRefusalCode = z.infer<typeof TalkRefusalCode>;

/**
 * `GET /v1/me/practice`: whether practice calls are open to me: not switched off, not barred, my email confirmed; else the first
 * of these reasons. `ready` does not say that somebody can reach me now: a missing profile (asking is then a 400), receiving
 * switched off, quiet hours, a live call and the daily limits are not in it. It says nothing about other people.
 */
export const PracticeOwnState = z.strictObject({
  state: z.enum(["ready", "practice_off", "email_not_confirmed"]),
  /** My own switch (`PracticeSettings`). It is independent of `state`: with it off I can still ask others. */
  requestsOn: z.boolean(),
});
export type PracticeOwnState = z.infer<typeof PracticeOwnState>;

/**
 * `PUT /v1/me/practice`, answered with `PracticeOwnState`: whether I want to be asked for practice calls, by anybody, friends
 * too. On for a new account. Off holds new requests to me, as receiving switched off does: I never see them, and the asker
 * cannot tell it from no answer. It ends no request that I was already shown, and no call; friends' calls still ring. One
 * thing can show: if I ask the asker myself while their request to me is held, mine is stored (201), where a shown one would
 * have been a conflict (409). No event tells my other devices of a change: they see it at their next `GET /v1/me/practice`.
 * Nobody else can read it. The last write wins.
 */
export const PracticeSettings = z.strictObject({ requestsOn: z.boolean() });
export type PracticeSettings = z.infer<typeof PracticeSettings>;

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;

function windowWithin(from: string, to: string, maxMs: number): boolean {
  const windowMs = utcMillis(to) - utcMillis(from);
  return windowMs > 0 && windowMs <= maxMs;
}

export const TalkRequest = z
  .strictObject({
    ...requestChoice,
    id: TalkRequestId,
    requester: AccountId,
    recipient: AccountId,
    status: TalkRequestStatus,
    createdAt: UtcTimestamp,
    expiresAt: UtcTimestamp,
    /** The one call this request was used up for: present exactly when `accepted`, also after that call has ended. */
    callId: CallId.optional(),
  })
  .refine((request) => request.requester !== request.recipient, "requester and recipient must differ")
  .refine((request) => (request.callId !== undefined) === (request.status === "accepted"), "callId goes with accepted, and only with it")
  .refine(
    (request) => windowWithin(request.createdAt, request.expiresAt, MAX_TALK_REQUEST_TTL_SECONDS * MS_PER_SECOND),
    `a request must stay open for a positive time of at most ${MAX_TALK_REQUEST_TTL_SECONDS} s`,
  );
export type TalkRequest = z.infer<typeof TalkRequest>;

/**
 * `POST /v1/talk-requests/:id/actions`. accept, decline: the recipient. cancel: the requester. The reply to accept is the
 * `TalkCallView`, to the others the `TalkRequest`. Repeating an accept from the same session
 * returns the same call while it is running, and never a second one: after its end, or from another session, it is refused.
 * `requestId` must equal the `:id` of the path, for every action and also for a repeated one.
 */
export const TalkRequestAction = z.strictObject({
  requestId: TalkRequestId,
  action: z.enum(["accept", "decline", "cancel"]),
});
export type TalkRequestAction = z.infer<typeof TalkRequestAction>;

/**
 * REST view of a practice call. It exists only once the request is accepted, so it is never `ringing`. `caller` is the
 * requester and `callee` the recipient. `acceptedByThisSession` works as in `CallView` (D-112).
 */
export const TalkCallView = z
  .strictObject({
    id: CallId,
    kind: z.literal("practice"),
    requestId: TalkRequestId,
    caller: AccountId,
    callee: AccountId,
    language: LanguageCode,
    state: z.enum(["accepted", "ended"]),
    createdAt: UtcTimestamp,
    /** The call ends by itself at this time. */
    endsAt: UtcTimestamp,
    acceptedByThisSession: z.boolean().optional(),
  })
  .refine((call) => call.caller !== call.callee, "caller and callee must differ")
  .refine(
    (call) => windowWithin(call.createdAt, call.endsAt, MAX_PRACTICE_CALL_MINUTES * MS_PER_MINUTE),
    `a practice call must last a positive time of at most ${MAX_PRACTICE_CALL_MINUTES} minutes`,
  )
  .refine(
    (call) => call.acceptedByThisSession === undefined || call.state === "accepted",
    "acceptedByThisSession is only valid on an accepted call",
  );
export type TalkCallView = z.infer<typeof TalkCallView>;

type BoundRequest = { id: string; kind: string; requester: string; recipient: string };
type BoundCall = { requestId: string; kind: string; caller: string; callee: string };

/**
 * The comparison that every `requestBindingValid` needs: the call names this very request, is of its kind, and connects its
 * two people in their roles. At accept it is the whole fact: `call` is the call about to be made, with the `requestId` that
 * the recipient sent. The same two people can have an older request, so comparing only the people is not enough. For a call
 * that exists (token, join) it is not enough: the request must also be `accepted` and name this call.
 */
export function talkRequestBindsCall(request: BoundRequest, call: BoundCall): boolean {
  return request.id === call.requestId && request.kind === call.kind && request.requester === call.caller && request.recipient === call.callee;
}

/**
 * Checked at every stage. "Either" covers both people, so a refusal does not say whose state it was. A route decides the
 * state of the ACTING person (the requester when asking, the recipient when accepting: not confirmed, restricted, in a
 * call) by itself first, and never turns these reasons into a reply. The same goes for `eitherInLiveCall` below: a busy
 * partner stays hidden.
 *
 * Facts are plain records with their own fields. Two people are kept apart only by a block, a restriction, the limit on
 * requests to one person (`withinLimits`), or because one cannot see the other's profile (`otherReachable`). There is no
 * other exclusion of a pair yet; one that is added later (say "not this person again") gets its own fact here, and strict
 * facts then make every caller supply it.
 */
const practicePairFacts = {
  /** The server's switch for this kind of call. */
  kindEnabled: z.boolean(),
  /**
   * Either account has blocked the other. At the request stage also: the recipient has blocked a closed account of the
   * requester's line (T-048), but not when the two are friends or both see a pending friend request: there an old block
   * does not count today either, and the profile stays visible. Not at accept and later.
   */
  blockedEitherWay: z.boolean(),
  /** Either account's status is anything but active. */
  eitherSuspended: z.boolean(),
  /** Staff barred either account from this kind of call. */
  eitherRestricted: z.boolean(),
  callerDeclaredAdult: z.boolean(),
  calleeDeclaredAdult: z.boolean(),
  bothEmailConfirmed: z.boolean(),
};

/** For a call that already exists. */
const practiceCallFacts = {
  ...practicePairFacts,
  /** The account that asks for the token, or joins, is this call's caller or callee. */
  requesterIsParticipant: z.boolean(),
  /** The call's request is `accepted`, names this call as its one call, and `talkRequestBindsCall` holds. */
  requestBindingValid: z.boolean(),
  /** The call's state is `accepted` now. That it once was accepted does not count: an ended call stays ended. */
  callAccepted: z.boolean(),
  /** Now is at or after the call's `endsAt`. Also true when that time is missing. */
  pastDeadline: z.boolean(),
};

export const PracticeRequestFacts = z.strictObject({
  ...practicePairFacts,
  /** The requester can see the recipient's profile, by the same rule as `GET /v1/profiles/:id`. */
  otherReachable: z.boolean(),
  /** Both people have the chosen language, as speaker or learner. */
  languageShared: z.boolean(),
  /**
   * The requester is under the server's limits on requests (open at once, per day, and to this person), and the recipient
   * under the limit on open requests shown to them.
   */
  withinLimits: z.boolean(),
  /** Either person has a ringing or accepted call of ANY kind, with anyone, including each other. */
  eitherInLiveCall: z.boolean(),
});
export type PracticeRequestFacts = z.infer<typeof PracticeRequestFacts>;

/**
 * For the FIRST accept of a pending request. A repeated accept is not this stage: the server checks that the actor is the
 * recipient, finds the request's one call, and decides with the `token` stage.
 */
export const PracticeAcceptFacts = z.strictObject({
  ...practicePairFacts,
  actorIsRecipient: z.boolean(),
  requestPending: z.boolean(),
  /** Now is at or after the request's `expiresAt`. */
  requestExpired: z.boolean(),
  /** `talkRequestBindsCall` holds for the stored request and the call about to be made. */
  requestBindingValid: z.boolean(),
  /** The requester still has a sign-in, or the two are friends. */
  otherReachable: z.boolean(),
  /** As at the request stage, read again now. */
  languageShared: z.boolean(),
  /**
   * The requester still keeps the limits as they are now. This request counts once, as the one already sent: accepting it
   * never uses up another. The recipient's limit on open requests does not count here.
   */
  withinLimits: z.boolean(),
  eitherInLiveCall: z.boolean(),
});
export type PracticeAcceptFacts = z.infer<typeof PracticeAcceptFacts>;

export const PracticeTokenFacts = z.strictObject({
  ...practiceCallFacts,
  /** True for the caller; for the callee, only for the login session that accepted (D-112). */
  sessionAllowed: z.boolean(),
});
export type PracticeTokenFacts = z.infer<typeof PracticeTokenFacts>;

export const PracticeJoinFacts = z.strictObject({
  ...practiceCallFacts,
  /** The LiveKit identity that joined is the one issued to this participant of this call. */
  identityBound: z.boolean(),
  /** The room that was joined is the call's current room, not an earlier one with the same name. */
  roomCurrent: z.boolean(),
});
export type PracticeJoinFacts = z.infer<typeof PracticeJoinFacts>;

/** Why the server refused. For server logs as a fixed code; the other person's reasons are never sent to a client. */
export const CallRefusalReason = z.enum([
  ...CallIneligibleReason.options,
  "unknown_kind",
  "unknown_stage",
  "not_supported",
  "ring_not_allowed",
  "kind_disabled",
  "restricted",
  "email_not_confirmed",
  "language_not_shared",
  "not_reachable",
  "over_limit",
  "busy",
  "not_recipient",
  "request_closed",
  "request_expired",
  "binding_invalid",
  "past_deadline",
  "other_session",
  "identity_invalid",
  "room_outdated",
]);
export type CallRefusalReason = z.infer<typeof CallRefusalReason>;

export type CallDecision = { eligible: true } | { eligible: false; reason: CallRefusalReason };

const refuse = (reason: CallRefusalReason): CallDecision => ({ eligible: false, reason });

type Check = readonly [refused: boolean, reason: CallRefusalReason];

/** The first pair whose condition is true decides. */
function firstRefusal(checks: readonly Check[]): CallDecision {
  const hit = checks.find(([refused]) => refused);
  return hit === undefined ? { eligible: true } : refuse(hit[1]);
}

type PairFacts = { [K in keyof typeof practicePairFacts]: boolean };
const pairChecks = (facts: PairFacts) => [
  [!facts.kindEnabled, "kind_disabled"],
  [facts.blockedEitherWay, "blocked"],
  [facts.eitherSuspended, "suspended"],
  [facts.eitherRestricted, "restricted"],
  [!facts.callerDeclaredAdult || !facts.calleeDeclaredAdult, "not_adult"],
  [!facts.bothEmailConfirmed, "email_not_confirmed"],
] as const;

type RunningCallFacts = { [K in keyof typeof practiceCallFacts]: boolean };
/** Who is asking comes first: `credential` is the login session at token, the room identity at join. */
const runningCallChecks = (facts: RunningCallFacts, credential: Check): Check[] => [
  [!facts.requesterIsParticipant, "not_participant"],
  credential,
  [!facts.requestBindingValid, "binding_invalid"],
  [!facts.callAccepted, "not_accepted"],
  [facts.pastDeadline, "past_deadline"],
  ...pairChecks(facts),
];

function practiceDecision(stage: CallStage, input: unknown): CallDecision {
  switch (stage) {
    case "ring":
      return refuse("ring_not_allowed");
    case "request": {
      const facts = PracticeRequestFacts.parse(input);
      return firstRefusal([
        ...pairChecks(facts),
        [!facts.otherReachable, "not_reachable"],
        [!facts.languageShared, "language_not_shared"],
        [!facts.withinLimits, "over_limit"],
        [facts.eitherInLiveCall, "busy"],
      ]);
    }
    case "accept": {
      const facts = PracticeAcceptFacts.parse(input);
      return firstRefusal([
        [!facts.actorIsRecipient, "not_recipient"],
        [!facts.requestPending, "request_closed"],
        [facts.requestExpired, "request_expired"],
        [!facts.requestBindingValid, "binding_invalid"],
        ...pairChecks(facts),
        [!facts.otherReachable, "not_reachable"],
        [!facts.languageShared, "language_not_shared"],
        [!facts.withinLimits, "over_limit"],
        [facts.eitherInLiveCall, "busy"],
      ]);
    }
    case "token": {
      const facts = PracticeTokenFacts.parse(input);
      return firstRefusal(runningCallChecks(facts, [!facts.sessionAllowed, "other_session"]));
    }
    case "join": {
      const facts = PracticeJoinFacts.parse(input);
      return firstRefusal([
        ...runningCallChecks(facts, [!facts.identityBound, "identity_invalid"]),
        [!facts.roomCurrent, "room_outdated"],
      ]);
    }
  }
}

/**
 * Friend calls keep their own two rules, unchanged. They have no request stage: a friend call starts by ringing.
 *
 * They cover the friendship, and at token and join also that the account takes part in an accepted call. The server keeps
 * checking the rest beside them, as it does today, in `calls/routes.ts`, `rooms/routes.ts` and `rooms/join-check.ts`:
 * - ring: this rule runs when the call is made and again, on fresh facts, before each event and each push, together with the
 *   check that the call still rings;
 * - accept: the actor is the callee, the call is ringing, and no room clean-up is pending. The ring window is checked again at
 *   the UPDATE. A repeat from the session that accepted gets the same call while it is running; any other repeat is refused;
 * - token: the deadline, also for the token's own expiry, the accepting session (D-112), no pending room clean-up, and the
 *   room's current generation;
 * - join: the deadline, the identity, the current and ready room, and no pending clean-up.
 */
function friendDecision(stage: CallStage, input: unknown): CallDecision {
  switch (stage) {
    case "request":
      return refuse("not_supported");
    case "accept":
    case "ring":
      return callRingEligibility(CallRingFacts.parse(input));
    case "token":
    case "join":
      return roomTokenEligibility(RoomTokenFacts.parse(input));
  }
}

/**
 * The one rule for every kind of call at every stage. `kind` and `stage` are plain strings on purpose: a value read from
 * the database that this version does not know is refused, never treated as a friend call. Wrong or missing facts throw.
 *
 * It decides on facts only. The server's own duties (PROJECT.md, D-250):
 * - read all facts in one statement, after its last lock wait; the one exception is the INSERT of a call, which can still wait.
 *   For a practice call the server then reads once more what may have changed meanwhile (the two people, the recipient's
 *   sign-in, the switch, other calls) and rolls everything back if one of them no longer holds. A friend's call is checked
 *   again before the ring's event and its VoIP push (see `friendDecision`);
 * - END a live call on a block, a suspension, a closed account, a missing adult declaration, a restriction, switching the
 *   kind off, its `endsAt`, and when its kind is one this version does not know. Refusing the next token or join is not
 *   enough, because LiveKit keeps connected people connected (D-004). An email that is no longer confirmed refuses the next
 *   token and join, but does not end a call by itself;
 * - never change a pending request in anything but its status: not its id, kind, people, language, prompt, key or times;
 * - use a request up for exactly one call, in the transaction that accepts it. A repeated accept gets that same call
 *   while it is running and a refusal afterwards, never a second call;
 * - hold everyone to one live call at a time, also when two requests are accepted at the same moment.
 */
export function callEligibility(input: { kind: string; stage: string; facts: unknown }): CallDecision {
  const kind = CallKind.safeParse(input.kind);
  if (!kind.success) return refuse("unknown_kind");
  const stage = CallStage.safeParse(input.stage);
  if (!stage.success) return refuse("unknown_stage");
  switch (kind.data) {
    case "friend":
      return friendDecision(stage.data, input.facts);
    case "practice":
      return practiceDecision(stage.data, input.facts);
    case "open":
      return refuse("not_supported");
  }
}
