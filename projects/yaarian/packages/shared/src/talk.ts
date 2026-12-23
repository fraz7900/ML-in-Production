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

/** `join` covers every join and rejoin of the room. */
export const CallStage = z.enum(["request", "accept", "ring", "token", "join"]);
export type CallStage = z.infer<typeof CallStage>;

/** Default time a request stays open. The server stamps it into `expiresAt`; clients count down to that, not to this. */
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

/** `POST /v1/talk-requests`. Sending the same key again returns the same request. */
export const TalkRequestCreate = z.strictObject({ ...requestChoice, to: AccountId, idempotencyKey: z.uuidv4() });
export type TalkRequestCreate = z.infer<typeof TalkRequestCreate>;

/**
 * `closed` is deliberately one word for declined, expired, blocked, busy and switched off, so the asker cannot infer which.
 * `cancelled` is the asker's own act.
 */
export const TalkRequestStatus = z.enum(["pending", "accepted", "cancelled", "closed"]);
export type TalkRequestStatus = z.infer<typeof TalkRequestStatus>;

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
  })
  .refine((request) => request.requester !== request.recipient, "requester and recipient must differ")
  .refine(
    (request) => windowWithin(request.createdAt, request.expiresAt, MAX_TALK_REQUEST_TTL_SECONDS * MS_PER_SECOND),
    `a request must stay open for a positive time of at most ${MAX_TALK_REQUEST_TTL_SECONDS} s`,
  );
export type TalkRequest = z.infer<typeof TalkRequest>;

/** accept, decline: the recipient. cancel: the requester. */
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

/** Checked at every stage, so a change during a call also refuses the next token, join or rejoin. */
const practicePairFacts = {
  /** The server's switch for this kind of call. */
  kindEnabled: z.boolean(),
  /** Either account has blocked the other. */
  blockedEitherWay: z.boolean(),
  /** Either account is suspended or banned. */
  eitherSuspended: z.boolean(),
  /** Staff barred either account from this kind of call. */
  eitherRestricted: z.boolean(),
  callerDeclaredAdult: z.boolean(),
  calleeDeclaredAdult: z.boolean(),
  bothEmailConfirmed: z.boolean(),
};

/** The call exists, belongs to an accepted request with the same id, kind, caller and callee, and is still running. */
const practiceCallFacts = {
  ...practicePairFacts,
  requesterIsParticipant: z.boolean(),
  requestBindingValid: z.boolean(),
  callAccepted: z.boolean(),
  pastDeadline: z.boolean(),
};

export const PracticeRequestFacts = z.strictObject({
  ...practicePairFacts,
  /** Both people have the chosen language, as speaker or learner. */
  languageShared: z.boolean(),
  withinLimits: z.boolean(),
  eitherInLiveCall: z.boolean(),
});
export type PracticeRequestFacts = z.infer<typeof PracticeRequestFacts>;

export const PracticeAcceptFacts = z.strictObject({
  ...practicePairFacts,
  actorIsRecipient: z.boolean(),
  requestPending: z.boolean(),
  requestExpired: z.boolean(),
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
  /** The LiveKit identity is the one issued to this participant, for the current room. */
  identityBound: z.boolean(),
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
  "over_limit",
  "busy",
  "not_recipient",
  "request_closed",
  "request_expired",
  "binding_invalid",
  "past_deadline",
  "other_session",
  "identity_invalid",
]);
export type CallRefusalReason = z.infer<typeof CallRefusalReason>;

export type CallDecision = { eligible: true } | { eligible: false; reason: CallRefusalReason };

const refuse = (reason: CallRefusalReason): CallDecision => ({ eligible: false, reason });

/** The first pair whose condition is true decides. */
function firstRefusal(checks: ReadonlyArray<readonly [refused: boolean, reason: CallRefusalReason]>): CallDecision {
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
const runningCallChecks = (facts: RunningCallFacts) => [
  [!facts.requesterIsParticipant, "not_participant"],
  [!facts.requestBindingValid, "binding_invalid"],
  [!facts.callAccepted, "not_accepted"],
  [facts.pastDeadline, "past_deadline"],
  ...pairChecks(facts),
] as const;

function practiceDecision(stage: CallStage, input: unknown): CallDecision {
  switch (stage) {
    case "ring":
      return refuse("ring_not_allowed");
    case "request": {
      const facts = PracticeRequestFacts.parse(input);
      return firstRefusal([
        ...pairChecks(facts),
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
        ...pairChecks(facts),
        [facts.eitherInLiveCall, "busy"],
      ]);
    }
    case "token": {
      const facts = PracticeTokenFacts.parse(input);
      return firstRefusal([...runningCallChecks(facts), [!facts.sessionAllowed, "other_session"]]);
    }
    case "join": {
      const facts = PracticeJoinFacts.parse(input);
      return firstRefusal([...runningCallChecks(facts), [!facts.identityBound, "identity_invalid"]]);
    }
  }
}

/** Friend calls keep their own two rules, unchanged. They have no request stage: a friend call starts by ringing. */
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
 * It decides on facts only. The server must read them in one statement after its last lock wait, and must also enforce
 * what is not a yes-or-no fact here (state changes, one live call per person, the single use of a request).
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
