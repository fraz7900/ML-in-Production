import { z } from "zod";
/**
 * Calls between two people who are not friends (PROJECT.md "exactly three kinds", D-250; tasks/T-041.md).
 *
 * The asker picks one specific person and sends a `TalkRequest` with a fixed prompt. Only that person can accept, and
 * accepting uses the request up for exactly one call. Nothing rings and no room token exists before that. Neither a
 * request nor a call gives any right to chat. Friend calls (calls.ts) are unchanged.
 */
/** `open` (open-to-talk) is reserved: `callEligibility` refuses it until its own task is built. */
export declare const CallKind: z.ZodEnum<{
    friend: "friend";
    practice: "practice";
    open: "open";
}>;
export type CallKind = z.infer<typeof CallKind>;
/**
 * `join` covers every `participant_joined` event of the room, also the one after a drop: there is no separate stage for a
 * rejoin. A connection that resumes without that event is not checked at all, so ending a call must delete its room.
 */
export declare const CallStage: z.ZodEnum<{
    join: "join";
    accept: "accept";
    token: "token";
    request: "request";
    ring: "ring";
}>;
export type CallStage = z.infer<typeof CallStage>;
/**
 * Default time a request stays open. The server stamps it into `expiresAt`; `expiresAt` minus `createdAt` is the length. A
 * client starts ONE countdown of that length when it first learns of a request, does not start it again when it reads the
 * request once more, and never compares `expiresAt` with the phone's clock. Only the server's word ends a request.
 */
export declare const TALK_REQUEST_TTL_SECONDS = 60;
export declare const MAX_TALK_REQUEST_TTL_SECONDS = 300;
/** Default length of a practice call. The server stamps it into `endsAt`. */
export declare const PRACTICE_CALL_MINUTES = 30;
export declare const MAX_PRACTICE_CALL_MINUTES = 60;
export declare const TalkRequestId: z.ZodString;
export type TalkRequestId = z.infer<typeof TalkRequestId>;
/** Closed list: a request never carries free text. `{language}` is the only placeholder, filled by the app. */
export declare const TALK_PROMPTS: {
    readonly practice_together: "Would you like to practise speaking {language} together?";
    readonly practice_beginner: "I am a beginner in {language}. Would you practise with me?";
    readonly practice_short: "Do you have a few minutes to practise {language}?";
};
export type TalkPromptId = keyof typeof TALK_PROMPTS;
export declare const TalkPromptId: z.ZodEnum<{
    practice_together: "practice_together";
    practice_beginner: "practice_beginner";
    practice_short: "practice_short";
}>;
/**
 * `POST /v1/talk-requests`. The key belongs to the signed-in requester. Sending it again with the same choice (person, kind,
 * language, prompt) returns the same request, as it is now; with a different choice it is a 409 `conflict`, never a request to
 * somebody else. This holds as long as the server keeps the request: at least 24 hours after `createdAt`. After that the same
 * key makes a new request. So a client throws its key away 60 seconds after it first sent it, with or without a reply, and
 * then reads its list of requests instead of repeating.
 */
export declare const TalkRequestCreate: z.ZodObject<{
    to: z.ZodString;
    idempotencyKey: z.ZodUUID;
    kind: z.ZodLiteral<"practice">;
    language: z.ZodString;
    promptId: z.ZodEnum<{
        practice_together: "practice_together";
        practice_beginner: "practice_beginner";
        practice_short: "practice_short";
    }>;
}, z.core.$strict>;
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
export declare const TalkRequestStatus: z.ZodEnum<{
    accepted: "accepted";
    cancelled: "cancelled";
    pending: "pending";
    closed: "closed";
}>;
export type TalkRequestStatus = z.infer<typeof TalkRequestStatus>;
/**
 * The fixed codes of the talk routes, in the body `{ error }` with status 409, for the two limits 429. `not_available` is
 * about the other person and never says why. The other four are about the person who acts. `practice_off` means switched
 * off or barred, and does not say which. The server's error type, its log and the app's decoder take the codes from here.
 */
export declare const TalkRefusalCode: z.ZodEnum<{
    not_available: "not_available";
    email_not_confirmed: "email_not_confirmed";
    practice_off: "practice_off";
    day_limit: "day_limit";
    person_limit: "person_limit";
}>;
export type TalkRefusalCode = z.infer<typeof TalkRefusalCode>;
/**
 * `GET /v1/me/practice`: whether practice calls are open to me: not switched off, not barred, my email confirmed; else the first
 * of these reasons. `ready` does not say that somebody can reach me now: a missing profile (asking is then a 400), receiving
 * switched off, quiet hours, a live call and the daily limits are not in it. It says nothing about other people.
 */
export declare const PracticeOwnState: z.ZodObject<{
    state: z.ZodEnum<{
        email_not_confirmed: "email_not_confirmed";
        practice_off: "practice_off";
        ready: "ready";
    }>;
    requestsOn: z.ZodBoolean;
}, z.core.$strict>;
export type PracticeOwnState = z.infer<typeof PracticeOwnState>;
/**
 * `PUT /v1/me/practice`, answered with `PracticeOwnState`: whether I want to be asked for practice calls, by anybody, friends
 * too. On for a new account. Off holds new requests to me, as receiving switched off does: I never see them, and the asker
 * cannot tell it from no answer. It ends no request that I was already shown, and no call; friends' calls still ring. One
 * thing can show: if I ask the asker myself while their request to me is held, mine is stored (201), where a shown one would
 * have been a conflict (409). No event tells my other devices of a change: they see it at their next `GET /v1/me/practice`.
 * Nobody else can read it. The last write wins.
 */
export declare const PracticeSettings: z.ZodObject<{
    requestsOn: z.ZodBoolean;
}, z.core.$strict>;
export type PracticeSettings = z.infer<typeof PracticeSettings>;
export declare const TalkRequest: z.ZodObject<{
    id: z.ZodString;
    requester: z.ZodString;
    recipient: z.ZodString;
    status: z.ZodEnum<{
        accepted: "accepted";
        cancelled: "cancelled";
        pending: "pending";
        closed: "closed";
    }>;
    createdAt: z.ZodISODateTime;
    expiresAt: z.ZodISODateTime;
    callId: z.ZodOptional<z.ZodString>;
    kind: z.ZodLiteral<"practice">;
    language: z.ZodString;
    promptId: z.ZodEnum<{
        practice_together: "practice_together";
        practice_beginner: "practice_beginner";
        practice_short: "practice_short";
    }>;
}, z.core.$strict>;
export type TalkRequest = z.infer<typeof TalkRequest>;
/**
 * `POST /v1/talk-requests/:id/actions`. accept, decline: the recipient. cancel: the requester. The reply to accept is the
 * `TalkCallView`, to the others the `TalkRequest`. Repeating an accept from the same session
 * returns the same call while it is running, and never a second one: after its end, or from another session, it is refused.
 * `requestId` must equal the `:id` of the path, for every action and also for a repeated one.
 */
export declare const TalkRequestAction: z.ZodObject<{
    requestId: z.ZodString;
    action: z.ZodEnum<{
        accept: "accept";
        decline: "decline";
        cancel: "cancel";
    }>;
}, z.core.$strict>;
export type TalkRequestAction = z.infer<typeof TalkRequestAction>;
/**
 * REST view of a practice call. It exists only once the request is accepted, so it is never `ringing`. `caller` is the
 * requester and `callee` the recipient. `acceptedByThisSession` works as in `CallView` (D-112).
 */
export declare const TalkCallView: z.ZodObject<{
    id: z.ZodString;
    kind: z.ZodLiteral<"practice">;
    requestId: z.ZodString;
    caller: z.ZodString;
    callee: z.ZodString;
    language: z.ZodString;
    state: z.ZodEnum<{
        accepted: "accepted";
        ended: "ended";
    }>;
    createdAt: z.ZodISODateTime;
    endsAt: z.ZodISODateTime;
    acceptedByThisSession: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export type TalkCallView = z.infer<typeof TalkCallView>;
type BoundRequest = {
    id: string;
    kind: string;
    requester: string;
    recipient: string;
};
type BoundCall = {
    requestId: string;
    kind: string;
    caller: string;
    callee: string;
};
/**
 * The comparison that every `requestBindingValid` needs: the call names this very request, is of its kind, and connects its
 * two people in their roles. At accept it is the whole fact: `call` is the call about to be made, with the `requestId` that
 * the recipient sent. The same two people can have an older request, so comparing only the people is not enough. For a call
 * that exists (token, join) it is not enough: the request must also be `accepted` and name this call.
 */
export declare function talkRequestBindsCall(request: BoundRequest, call: BoundCall): boolean;
export declare const PracticeRequestFacts: z.ZodObject<{
    otherReachable: z.ZodBoolean;
    languageShared: z.ZodBoolean;
    withinLimits: z.ZodBoolean;
    eitherInLiveCall: z.ZodBoolean;
    kindEnabled: z.ZodBoolean;
    blockedEitherWay: z.ZodBoolean;
    eitherSuspended: z.ZodBoolean;
    eitherRestricted: z.ZodBoolean;
    callerDeclaredAdult: z.ZodBoolean;
    calleeDeclaredAdult: z.ZodBoolean;
    bothEmailConfirmed: z.ZodBoolean;
}, z.core.$strict>;
export type PracticeRequestFacts = z.infer<typeof PracticeRequestFacts>;
/**
 * For the FIRST accept of a pending request. A repeated accept is not this stage: the server checks that the actor is the
 * recipient, finds the request's one call, and decides with the `token` stage.
 */
export declare const PracticeAcceptFacts: z.ZodObject<{
    actorIsRecipient: z.ZodBoolean;
    requestPending: z.ZodBoolean;
    requestExpired: z.ZodBoolean;
    requestBindingValid: z.ZodBoolean;
    otherReachable: z.ZodBoolean;
    languageShared: z.ZodBoolean;
    withinLimits: z.ZodBoolean;
    eitherInLiveCall: z.ZodBoolean;
    kindEnabled: z.ZodBoolean;
    blockedEitherWay: z.ZodBoolean;
    eitherSuspended: z.ZodBoolean;
    eitherRestricted: z.ZodBoolean;
    callerDeclaredAdult: z.ZodBoolean;
    calleeDeclaredAdult: z.ZodBoolean;
    bothEmailConfirmed: z.ZodBoolean;
}, z.core.$strict>;
export type PracticeAcceptFacts = z.infer<typeof PracticeAcceptFacts>;
export declare const PracticeTokenFacts: z.ZodObject<{
    sessionAllowed: z.ZodBoolean;
    requesterIsParticipant: z.ZodBoolean;
    requestBindingValid: z.ZodBoolean;
    callAccepted: z.ZodBoolean;
    pastDeadline: z.ZodBoolean;
    kindEnabled: z.ZodBoolean;
    blockedEitherWay: z.ZodBoolean;
    eitherSuspended: z.ZodBoolean;
    eitherRestricted: z.ZodBoolean;
    callerDeclaredAdult: z.ZodBoolean;
    calleeDeclaredAdult: z.ZodBoolean;
    bothEmailConfirmed: z.ZodBoolean;
}, z.core.$strict>;
export type PracticeTokenFacts = z.infer<typeof PracticeTokenFacts>;
export declare const PracticeJoinFacts: z.ZodObject<{
    identityBound: z.ZodBoolean;
    roomCurrent: z.ZodBoolean;
    requesterIsParticipant: z.ZodBoolean;
    requestBindingValid: z.ZodBoolean;
    callAccepted: z.ZodBoolean;
    pastDeadline: z.ZodBoolean;
    kindEnabled: z.ZodBoolean;
    blockedEitherWay: z.ZodBoolean;
    eitherSuspended: z.ZodBoolean;
    eitherRestricted: z.ZodBoolean;
    callerDeclaredAdult: z.ZodBoolean;
    calleeDeclaredAdult: z.ZodBoolean;
    bothEmailConfirmed: z.ZodBoolean;
}, z.core.$strict>;
export type PracticeJoinFacts = z.infer<typeof PracticeJoinFacts>;
/** Why the server refused. For server logs as a fixed code; the other person's reasons are never sent to a client. */
export declare const CallRefusalReason: z.ZodEnum<{
    suspended: "suspended";
    not_participant: "not_participant";
    not_friends: "not_friends";
    blocked: "blocked";
    not_adult: "not_adult";
    not_warmed_up: "not_warmed_up";
    no_mutual_consent: "no_mutual_consent";
    receiving_off: "receiving_off";
    quiet_hours: "quiet_hours";
    not_accepted: "not_accepted";
    ring_expired: "ring_expired";
    email_not_confirmed: "email_not_confirmed";
    unknown_kind: "unknown_kind";
    unknown_stage: "unknown_stage";
    not_supported: "not_supported";
    ring_not_allowed: "ring_not_allowed";
    kind_disabled: "kind_disabled";
    restricted: "restricted";
    language_not_shared: "language_not_shared";
    not_reachable: "not_reachable";
    over_limit: "over_limit";
    busy: "busy";
    not_recipient: "not_recipient";
    request_closed: "request_closed";
    request_expired: "request_expired";
    binding_invalid: "binding_invalid";
    past_deadline: "past_deadline";
    other_session: "other_session";
    identity_invalid: "identity_invalid";
    room_outdated: "room_outdated";
}>;
export type CallRefusalReason = z.infer<typeof CallRefusalReason>;
export type CallDecision = {
    eligible: true;
} | {
    eligible: false;
    reason: CallRefusalReason;
};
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
export declare function callEligibility(input: {
    kind: string;
    stage: string;
    facts: unknown;
}): CallDecision;
export {};
