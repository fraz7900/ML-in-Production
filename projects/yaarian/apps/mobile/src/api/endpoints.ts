import {
  AccountStatusReason,
  AccountStatusView,
  Bio,
  CallConsentState,
  CallSettings,
  ChatMessage,
  DISCOVERY_PAGE_MAX,
  DiscoveryPage,
  FriendRequest,
  Friendship,
  ProfileCard,
  TalkRequest,
  type FriendshipId,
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

/** `GET /v1/friend-requests`: both directions, newest first; the client splits them by `to`. */
export const FriendRequestList = z.strictObject({ items: z.array(FriendRequest).max(MAX_LIST_ITEMS) });
export type FriendRequestList = z.infer<typeof FriendRequestList>;

/** `GET /v1/friendships`. */
export const FriendshipList = z.strictObject({ items: z.array(Friendship).max(MAX_LIST_ITEMS) });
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

/**
 * A string bio that this app's rules refuse (e.g. a later server allows more) is dropped so the card stays readable.
 * Anything that is not a string is still refused as everywhere.
 */
const readableBio = z
  .string()
  .transform((value) => {
    const parsed = Bio.safeParse(value);
    return parsed.success ? parsed.data : undefined;
  })
  .optional();

export const ProfileCardReply: z.ZodType<ProfileCard> = ProfileCard.extend({ bio: readableBio }).transform((card) => {
  if (card.bio !== undefined) return card;
  return { accountId: card.accountId, handle: card.handle, interests: card.interests, languages: card.languages };
});

export const DiscoveryPageReply: z.ZodType<DiscoveryPage> = DiscoveryPage.extend({
  items: z.array(ProfileCardReply).max(DISCOVERY_PAGE_MAX),
});

export { CallConsentState, CallSettings };
