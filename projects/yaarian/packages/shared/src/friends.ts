import { z } from "zod";

import { AccountId, DisplayHandle, FriendRequestId, FriendshipId, UtcTimestamp } from "./common.js";
import { InterestSlug, LanguageCode, type ProfileCard } from "./profiles.js";

/**
 * Friend requests: `POST /v1/friend-requests`, `POST /v1/friend-requests/:id/actions`.
 *
 * Nothing can be exchanged before acceptance. A request carries ONLY a fixed intro prompt chosen from a
 * closed list; there is no free-text field, so a stranger cannot be sent contact details or anything
 * else typed by the sender. A prompt's placeholder (a language or an interest) is filled only from the
 * SENDER's own profile enums, checked with `introUsesSenderProfile`. Clients render the text locally
 * from INTRO_PROMPTS.
 *
 * A request is `pending` until the recipient accepts or declines, the sender cancels, or it expires.
 * Only an accepted request creates a Friendship; only friends can chat (chat.ts) or set call consent
 * (consent.ts). A blocked account cannot send a request to the blocker (server-side; see safety.ts).
 */

export const FRIEND_REQUEST_TTL_DAYS = 14;

export const FriendRequestStatus = z.enum(["pending", "accepted", "declined", "cancelled", "expired"]);
export type FriendRequestStatus = z.infer<typeof FriendRequestStatus>;

type IntroPlaceholder = "language" | "interest" | null;

/**
 * The closed list of intro prompts. `{language}` / `{interest}` come from the sender's profile only.
 *
 * Two kinds (T-055): a `hello` says something, a `question` (the app calls sending one a poke) asks something that is easy to
 * answer. Both are the same friend request with the same rules. After the acceptance a question stands on top of the
 * new chat (`Friendship.opener`), so that the first message has something to answer. Questions ask for nothing that tells
 * where or who somebody is, and take nothing for granted about home, faith or family.
 *
 * The list grows. The server knows a new prompt first, then the apps. An app that meets an id it does not know, in a list, an
 * answer to an action, an event or an opener, keeps the request or friendship and reads it as a request without words
 * ("Would like to connect") or as a friendship without an opener; one unknown id never costs a whole list.
 */
export const INTRO_PROMPTS = {
  hi_connect: { kind: "hello", text: "Hi! I'd like to connect", placeholder: null },
  say_salaam: { kind: "hello", text: "Salaam! Nice to meet you", placeholder: null },
  new_here: { kind: "hello", text: "I'm new here and happy to make a friend", placeholder: null },
  culture_chat: { kind: "hello", text: "Want to chat about culture and everyday life?", placeholder: null },
  voice_later: { kind: "hello", text: "Up for a voice chat once we're friends?", placeholder: null },
  practise_language: { kind: "hello", text: "Want to practise {language} together?", placeholder: "language" },
  same_language: { kind: "hello", text: "We both speak {language}!", placeholder: "language" },
  language_exchange: { kind: "hello", text: "Happy to help with {language} if you help with yours", placeholder: "language" },
  shared_interest: { kind: "hello", text: "We share an interest in {interest}", placeholder: "interest" },
  interest_tips: { kind: "hello", text: "Would love your {interest} recommendations", placeholder: "interest" },
  ask_song: { kind: "question", text: "Which song do you never get tired of?", placeholder: null },
  ask_word: { kind: "question", text: "What is your favourite word in any language?", placeholder: null },
  ask_food: { kind: "question", text: "What do you like to cook, or to eat?", placeholder: null },
  ask_film: { kind: "question", text: "Which film could you watch again and again?", placeholder: null },
  ask_day: { kind: "question", text: "Which day of the year do you look forward to?", placeholder: null },
  ask_smile: { kind: "question", text: "What made you smile this week?", placeholder: null },
  ask_learn: { kind: "question", text: "What would you like to learn this year?", placeholder: null },
  ask_day_off: { kind: "question", text: "What does your perfect day off look like?", placeholder: null },
  ask_tea: { kind: "question", text: "Tea or coffee, and how do you make it?", placeholder: null },
  ask_saying: { kind: "question", text: "Which saying did you hear most when you grew up?", placeholder: null },
} as const satisfies Record<string, { kind: "hello" | "question"; text: string; placeholder: IntroPlaceholder }>;

export type IntroPromptId = keyof typeof INTRO_PROMPTS;
export const INTRO_PROMPT_IDS = Object.keys(INTRO_PROMPTS) as [IntroPromptId, ...IntroPromptId[]];
export const IntroPromptId = z.enum(INTRO_PROMPT_IDS);

/** Prompt selection: the id plus exactly the placeholder value that prompt needs, and nothing else. */
const introFields = {
  introPromptId: IntroPromptId,
  introLanguage: LanguageCode.optional(),
  introInterest: InterestSlug.optional(),
};

type IntroSelection = {
  introPromptId: IntroPromptId;
  introLanguage?: string | undefined;
  introInterest?: string | undefined;
};

function introPlaceholderShapeOk(selection: IntroSelection): boolean {
  const { placeholder } = INTRO_PROMPTS[selection.introPromptId];
  const hasLanguage = selection.introLanguage !== undefined;
  const hasInterest = selection.introInterest !== undefined;
  return hasLanguage === (placeholder === "language") && hasInterest === (placeholder === "interest");
}

const INTRO_SHAPE_MESSAGE = "intro placeholder must match the prompt: exactly the one value it needs";

export const FriendRequestCreate = z.strictObject({ to: AccountId, ...introFields }).refine(introPlaceholderShapeOk, INTRO_SHAPE_MESSAGE);
export type FriendRequestCreate = z.infer<typeof FriendRequestCreate>;

const requestFields = {
  id: FriendRequestId,
  from: AccountId,
  to: AccountId,
  ...introFields,
  status: FriendRequestStatus,
  createdAt: UtcTimestamp,
  expiresAt: UtcTimestamp,
};
const SELF_MESSAGE = "cannot send a friend request to yourself";
const twoPeople = (request: { from: string; to: string }): boolean => request.from !== request.to;

export const FriendRequest = z
  .strictObject(requestFields)
  .refine(introPlaceholderShapeOk, INTRO_SHAPE_MESSAGE)
  .refine(twoPeople, SELF_MESSAGE);
export type FriendRequest = z.infer<typeof FriendRequest>;

/** Server check: the placeholder value must come from the SENDER's own profile languages/interests. */
export function introUsesSenderProfile(selection: IntroSelection, sender: Pick<ProfileCard, "languages" | "interests">): boolean {
  if (!introPlaceholderShapeOk(selection)) return false;
  if (selection.introLanguage !== undefined) return sender.languages.includes(selection.introLanguage);
  if (selection.introInterest !== undefined) return sender.interests.includes(selection.introInterest);
  return true;
}

/** Renders the intro text locally from the closed prompt list (never from user text). */
export function renderIntro(selection: IntroSelection): string {
  const { text } = INTRO_PROMPTS[selection.introPromptId];
  return text
    .replace("{language}", selection.introLanguage ?? "")
    .replace("{interest}", selection.introInterest ?? "");
}

/** accept/decline: recipient only. cancel: sender only. Allowed only while `pending`. */
export const FriendRequestAction = z.strictObject({
  requestId: FriendRequestId,
  action: z.enum(["accept", "decline", "cancel"]),
});
export type FriendRequestAction = z.infer<typeof FriendRequestAction>;

export const FriendshipOpener = z
  .strictObject({ askedBy: AccountId, ...introFields })
  .refine(introPlaceholderShapeOk, INTRO_SHAPE_MESSAGE)
  .refine((opener) => INTRO_PROMPTS[opener.introPromptId].kind === "question", "only a question opens a chat");
export type FriendshipOpener = z.infer<typeof FriendshipOpener>;

/**
 * Friendships: `GET /v1/friendships` lists the caller's active friendships.
 *
 * Unfriend: `DELETE /v1/friendships/:friendshipId`, no body, `204` on success (T-027; D-055, D-061).
 * - One transaction: the server removes the friendship, deletes both sides' call consent and ends any ringing or
 *   accepted call between the pair. All of it commits together or not at all; LiveKit room cleanup runs after the
 *   commit and never changes the response.
 * - Call end (D-054, D-080): a call still live after the usual expiry checks ends like an ordinary user action. An
 *   accepted call ends as `call.ended` with reason `hangup`; a ringing call ends as `call.cancelled` if the unfriender
 *   is the caller and `call.declined` if the unfriender is the callee. The call's state, a later `GET` of it and a
 *   repeated action on it answer as after that ordinary action, with the same payload as the call action route's.
 *   If the ring deadline or the call's duration limit is reached first, the normal expiry or end applies instead
 *   (`call.expired`, `call.missed`, or `ended`). Unfriend adds no push of its own.
 * - The call event goes, best effort (M1 delivery model), to every connected session of both accounts, including the
 *   unfriender's other sessions. No friendship, consent or request event is sent to anyone (DQ-3 (a)); the
 *   unfriender's other sessions drop the friendship on their next REST resync.
 * - Idempotent: either party unfriending a friendship that is already removed (by either side's unfriend or by a block
 *   from either side) also answers `204` and changes nothing. So does any other well-formed id that is no friendship of
 *   the caller (D-643): once an erased account's friendships are gone, a `404` would tell a deletion from a block. A
 *   malformed id, and a caller who is signed out, closed or suspended, are answered as on the other friendship routes.
 * - The ex-friend is not told: no event or push about the friendship or consent (consent stays private, consent.ts).
 *   Apart from the end of a call that was live at the moment of the unfriend (above), everything the ex-friend can
 *   observe about the old friendship is the same as after a block (D-080): it disappears from their next
 *   `GET /v1/friendships`, and chat reads and writes, consent reads and writes and call creation on it answer
 *   `404 not_found` (these routes require an active friendship; only `DELETE` accepts a removed one, as above).
 * - Chat history (DQ-1 (a)): messages stay on the server, unreachable through the API for both sides, until the
 *   data-retention work deletes them. A later re-friend creates a new friendship id with an empty history, not warmed
 *   up and with no consent.
 * - Unlike block, unfriend does not stop new friend requests (DQ-2 (a)). So the request path can tell an unfriend from
 *   a block; this is accepted because unfriend is not a safety action and the request path's `404` is also given for
 *   an inactive or non-adult account, so it does not identify a block. The unfriend/block privacy test excludes the
 *   request path for this reason.
 */
export const Friendship = z.strictObject({
  id: FriendshipId,
  friend: AccountId,
  friendHandle: DisplayHandle,
  since: UtcTimestamp,
  /**
   * The question that the accepted request carried (T-055). `askedBy` is one of the two friends: the caller or `friend`
   * (the server's promise; an app that meets anybody else shows no opener). Left out for a `hello`. It belongs to this
   * friendship and goes with it: a later friendship of the same two has its own or none. It is no chat message: it has no
   * id, counts for no warm-up and cannot be reported as one.
   */
  opener: FriendshipOpener.optional(),
});
export type Friendship = z.infer<typeof Friendship>;

const openerOfRequest = (request: { from: string } & IntroSelection, opener: FriendshipOpener | undefined): boolean =>
  opener === undefined ||
  (opener.askedBy === request.from &&
    opener.introPromptId === request.introPromptId &&
    opener.introLanguage === request.introLanguage &&
    opener.introInterest === request.introInterest);

/**
 * The answer to `POST /v1/friend-requests/:id/actions`: the request as it stands now and, after an `accept`, the friendship
 * that this very action made, as the caller's list shows it. The one who accepts opens the new chat from it (T-055): the
 * list is cut off at the server's limit, oldest first, so somebody with many friends would not find the new one there
 * (F-T-055-153). Only this answer carries it, no event and no list of requests. Who loses the answer looks at the list:
 * accepting again says `409 conflict`, as before.
 *
 * The server sends the friendship first, then the apps demand it: an app of today drops a field that it does not know, but
 * an app that reads this answer fails on an accepted request without a friendship.
 */
export const FriendRequestAnswer = z
  .strictObject({ ...requestFields, friendship: Friendship.optional() })
  .refine(introPlaceholderShapeOk, INTRO_SHAPE_MESSAGE)
  .refine(twoPeople, SELF_MESSAGE)
  .refine((answer) => (answer.friendship !== undefined) === (answer.status === "accepted"), "an accepted request, and no other, comes with its friendship")
  .refine((answer) => answer.friendship === undefined || answer.friendship.friend === answer.from, "the new friend is the sender of the request")
  .refine((answer) => openerOfRequest(answer, answer.friendship?.opener), "the opener is the question of this very request");
export type FriendRequestAnswer = z.infer<typeof FriendRequestAnswer>;
