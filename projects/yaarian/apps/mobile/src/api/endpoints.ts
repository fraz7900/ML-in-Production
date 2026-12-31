import {
  AccountId,
  AccountStatusReason,
  AccountStatusView,
  CallConsentState,
  CallSettings,
  ChatMessage,
  DISCOVERY_PAGE_MAX,
  DiscoveryPage,
  FriendRequestId,
  FriendRequestStatus,
  Friendship,
  FriendshipOpener,
  INTRO_PROMPTS,
  InterestSlug,
  LanguageCode,
  ProfileCard,
  TalkRequest,
  UtcTimestamp,
  type FriendshipId,
  type IntroPromptId,
} from "@yaarian/shared";
import { z } from "zod";

/**
 * Every REST path and response shape the app uses, in one place. The paths and list shapes follow the
 * binding "API alignment" table in tasks/T-009.md (lists are `{ items: T[] }`, at most 200 items).
 * Response bodies are always parsed with strict schemas built from the shared ones, after unknown keys are
 * dropped (`serverData.ts`, D-260).
 */
export const PATHS = {
  accounts: "/v1/accounts",
  account: "/v1/account",
  accountStatus: "/v1/account/status",
  session: "/v1/session",
  sessionRenew: "/v1/session/renew",
  discovery: "/v1/discovery",
  catalog: "/v1/catalog",
  myProfile: "/v1/me/profile",
  profile: (accountId: string) => `/v1/profiles/${accountId}`,
  friendRequests: "/v1/friend-requests",
  friendRequestAction: (id: string) => `/v1/friend-requests/${id}/actions`,
  friendships: "/v1/friendships",
  friendship: (id: FriendshipId) => `/v1/friendships/${id}`,
  messages: (id: FriendshipId) => `/v1/friendships/${id}/messages`,
  callConsent: (id: FriendshipId) => `/v1/friendships/${id}/call-consent`,
  /** v2: GET and PUT answer a `CallConsentOffer`; `callConsentConfirm` is POSTed with the offer's receipt. */
  callConsentOffer: (id: FriendshipId) => `/v2/friendships/${id}/call-consent`,
  callConsentConfirm: (id: FriendshipId) => `/v2/friendships/${id}/call-consent/confirm`,
  callSettings: "/v1/me/call-settings",
  blocks: "/v1/blocks",
  reports: "/v1/reports",
  events: "/v1/events",
  talkRequests: "/v1/talk-requests",
  talkRequest: (id: string) => `/v1/talk-requests/${id}`,
  talkRequestAction: (id: string) => `/v1/talk-requests/${id}/actions`,
  myPractice: "/v1/me/practice",
} as const;

export const MAX_LIST_ITEMS = 200;

/** A friend request whose `introPromptId` may be a newer prompt this app does not know yet. */
const knownPlaceholderOk = (request: { introPromptId: string; introLanguage?: string | undefined; introInterest?: string | undefined }): boolean => {
  if (!Object.prototype.hasOwnProperty.call(INTRO_PROMPTS, request.introPromptId)) return true;
  const { placeholder } = INTRO_PROMPTS[request.introPromptId as IntroPromptId];
  return (request.introLanguage !== undefined) === (placeholder === "language") && (request.introInterest !== undefined) === (placeholder === "interest");
};

export const ReadableFriendRequest = z
  .strictObject({
    id: FriendRequestId,
    from: AccountId,
    to: AccountId,
    introPromptId: z.string(),
    introLanguage: LanguageCode.optional(),
    introInterest: InterestSlug.optional(),
    status: FriendRequestStatus,
    createdAt: UtcTimestamp,
    expiresAt: UtcTimestamp,
  })
  .refine(knownPlaceholderOk, "intro placeholder must match the prompt: exactly the one value it needs")
  .refine((request) => request.from !== request.to, "cannot send a friend request to yourself");
export type ReadableFriendRequest = z.infer<typeof ReadableFriendRequest>;

/** `GET /v1/friend-requests`: both directions, newest first; the client splits them by `to`. */
export const FriendRequestList = z.strictObject({ items: z.array(ReadableFriendRequest).max(MAX_LIST_ITEMS) });
export type FriendRequestList = z.infer<typeof FriendRequestList>;

/** `GET /v1/friendships`: an unknown opener becomes no opener, never failing the list (F-T-055-31). */
const readableOpener = z.strictObject({ askedBy: AccountId, introPromptId: z.string() }).optional();

export const ReadableFriendship = Friendship.extend({ opener: readableOpener }).transform((item) => {
  if (item.opener === undefined) return { id: item.id, friend: item.friend, friendHandle: item.friendHandle, since: item.since };
  const parsed = FriendshipOpener.safeParse(item.opener);
  return parsed.success
    ? { id: item.id, friend: item.friend, friendHandle: item.friendHandle, since: item.since, opener: parsed.data }
    : { id: item.id, friend: item.friend, friendHandle: item.friendHandle, since: item.since };
});

/** `POST /v1/friend-requests/:id/actions`: optional `friendship` on `accept` (older servers omit it; F-T-055-153). */
export const ReadableFriendRequestAnswer = z
  .strictObject({
    id: FriendRequestId,
    from: AccountId,
    to: AccountId,
    introPromptId: z.string(),
    introLanguage: LanguageCode.optional(),
    introInterest: InterestSlug.optional(),
    status: FriendRequestStatus,
    createdAt: UtcTimestamp,
    expiresAt: UtcTimestamp,
    friendship: ReadableFriendship.optional(),
  })
  .refine(knownPlaceholderOk, "intro placeholder must match the prompt: exactly the one value it needs")
  .refine((request) => request.from !== request.to, "cannot send a friend request to yourself")
  .refine((answer) => answer.friendship === undefined || answer.status === "accepted", "only an accepted request comes with a friendship")
  .refine((answer) => answer.friendship === undefined || answer.friendship.friend === answer.from, "the new friend is the sender of the request");
export type ReadableFriendRequestAnswer = z.infer<typeof ReadableFriendRequestAnswer>;

/** `GET /v1/friendships`. */
export const FriendshipList = z.strictObject({ items: z.array(ReadableFriendship).max(MAX_LIST_ITEMS) });
export type FriendshipList = z.infer<typeof FriendshipList>;

/** `GET /v1/friendships/:id/messages`, oldest first, latest 200. */
export const MessageList = z.strictObject({ items: z.array(ChatMessage).max(MAX_LIST_ITEMS) });
export type MessageList = z.infer<typeof MessageList>;

/** `GET /v1/talk-requests`: the open requests the viewer may see, and an accepted one whose call still runs. */
export const TalkRequestList = z.strictObject({ items: z.array(TalkRequest).max(MAX_LIST_ITEMS) });

const [activeAccount, suspendedAccount, bannedAccount] = AccountStatusView.options;
/**
 * A reason word added later reads as `rules`, so that the answer stays readable (`account-status.ts`). Only a word: what
 * is no string is still refused, as everywhere.
 */
const laterReason = z.string().transform((word) => AccountStatusReason.catch("rules").parse(word));

/** `GET /v1/account/status`, the one reply a suspended or banned person still gets (T-053). */
export const AccountStatusReply: z.ZodType<AccountStatusView> = z.discriminatedUnion("status", [
  activeAccount,
  suspendedAccount.extend({ reason: laterReason }),
  bannedAccount.extend({ reason: laterReason }),
]);

export const ProfileCardReply: z.ZodType<ProfileCard> = ProfileCard;

export const DiscoveryPageReply: z.ZodType<DiscoveryPage> = DiscoveryPage.extend({
  items: z.array(ProfileCardReply).max(DISCOVERY_PAGE_MAX),
});

export { CallConsentState, CallSettings };
