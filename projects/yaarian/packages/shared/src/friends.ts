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

/** The closed list of intro prompts. `{language}` / `{interest}` come from the sender's profile only. */
export const INTRO_PROMPTS = {
  hi_connect: { text: "Hi! I'd like to connect", placeholder: null },
  say_salaam: { text: "Salaam! Nice to meet you", placeholder: null },
  new_here: { text: "I'm new here and happy to make a friend", placeholder: null },
  culture_chat: { text: "Want to chat about culture and everyday life?", placeholder: null },
  voice_later: { text: "Up for a voice chat once we're friends?", placeholder: null },
  practise_language: { text: "Want to practise {language} together?", placeholder: "language" },
  same_language: { text: "We both speak {language}!", placeholder: "language" },
  language_exchange: { text: "Happy to help with {language} if you help with yours", placeholder: "language" },
  shared_interest: { text: "We share an interest in {interest}", placeholder: "interest" },
  interest_tips: { text: "Would love your {interest} recommendations", placeholder: "interest" },
} as const satisfies Record<string, { text: string; placeholder: IntroPlaceholder }>;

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

export const FriendRequest = z
  .strictObject({
    id: FriendRequestId,
    from: AccountId,
    to: AccountId,
    ...introFields,
    status: FriendRequestStatus,
    createdAt: UtcTimestamp,
    expiresAt: UtcTimestamp,
  })
  .refine(introPlaceholderShapeOk, INTRO_SHAPE_MESSAGE)
  .refine((request) => request.from !== request.to, "cannot send a friend request to yourself");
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

export const Friendship = z.strictObject({
  id: FriendshipId,
  friend: AccountId,
  friendHandle: DisplayHandle,
  since: UtcTimestamp,
});
export type Friendship = z.infer<typeof Friendship>;
