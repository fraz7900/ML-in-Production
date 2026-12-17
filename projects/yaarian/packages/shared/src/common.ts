import { z } from "zod";

/**
 * Building blocks shared by every Yaarian contract.
 *
 * Product invariants encoded by this package (interface lock, see PROJECT.md "## yaarian"):
 * - Accounts are persistent and pseudonymous (opaque account id + chosen handle), never anonymous.
 * - There is no random or anonymous chat: no queue, no matchmaking, no roulette. Contact starts with an
 *   explicit friend request after filtered browsing.
 * - Privacy: no client-visible payload carries an email, phone number, real name, IP address, device
 *   identifier or location. Every object schema is strict (unknown keys are rejected, not stripped)
 *   and every string is bounded and, where it is not user prose, character-restricted.
 */

/** base64url without padding. */
const BASE64URL = "[A-Za-z0-9_-]";
/** At least 128 bits of randomness: 22 base64url chars = 132 bits. */
const MIN_RANDOM_CHARS = 22;
const MAX_RANDOM_CHARS = 64;

/**
 * Schema for a server-generated random id `<prefix>_<base64url>`. The prefix makes id kinds
 * non-interchangeable (a FriendshipId never validates as an AccountId); the body carries no meaning.
 */
export function opaqueId<const P extends string>(prefix: P) {
  const pattern = new RegExp(`^${prefix}_${BASE64URL}{${MIN_RANDOM_CHARS},${MAX_RANDOM_CHARS}}$`);
  return z
    .string()
    .regex(pattern, `must be an opaque id: ${prefix}_ followed by ${MIN_RANDOM_CHARS}+ base64url chars`);
}

export const AccountId = opaqueId("acct");
export type AccountId = z.infer<typeof AccountId>;

export const FriendRequestId = opaqueId("freq");
export type FriendRequestId = z.infer<typeof FriendRequestId>;

export const FriendshipId = opaqueId("fshp");
export type FriendshipId = z.infer<typeof FriendshipId>;

export const MessageId = opaqueId("msg");
export type MessageId = z.infer<typeof MessageId>;

export const CallId = opaqueId("call");
export type CallId = z.infer<typeof CallId>;

export const ReportId = opaqueId("rpt");
export type ReportId = z.infer<typeof ReportId>;

/** Per-signaling-frame id, echoed as `refEventId` in a resulting error. */
export const EventId = opaqueId("evt");
export type EventId = z.infer<typeof EventId>;

/** Opaque pagination cursor issued by the server. */
export const Cursor = z
  .string()
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/, "must be an opaque cursor");
export type Cursor = z.infer<typeof Cursor>;

const MAX_HANDLE_DIGITS = 4;

/**
 * User-chosen display handle, e.g. `chai_lover`. 3-20 chars: a letter first, then letters, digits or
 * `_`, with at most 4 digits in total. That leaves no room for an email (`@`, `.`), an IP address
 * (`.`, `:`) or a phone number (too few digits). Uniqueness and moderation are server-side.
 */
export const DisplayHandle = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{2,19}$/, "must be 3-20 letters, digits or _, starting with a letter")
  .refine(
    (handle) => (handle.match(/[0-9]/g)?.length ?? 0) <= MAX_HANDLE_DIGITS,
    `must contain at most ${MAX_HANDLE_DIGITS} digits`,
  );
export type DisplayHandle = z.infer<typeof DisplayHandle>;

/** ISO 8601 UTC timestamp with a `Z` offset, e.g. `2026-12-16T23:59:59Z`. */
export const UtcTimestamp = z.iso.datetime();
export type UtcTimestamp = z.infer<typeof UtcTimestamp>;

const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_LIKE = /(?:\d[\s().-]*){7,}/;
const URL_LIKE = /(?:https?:\/\/|www\.)\S+/i;

/**
 * Bounded prose shown to someone who is NOT yet a friend (friend-request intros). Rejects email
 * addresses, phone numbers (7+ digits, separators allowed) and links, so contact details cannot be
 * pushed to a stranger before they accept.
 */
export function strangerSafeText(maxLength: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((text) => !EMAIL_LIKE.test(text), "must not contain an email address")
    .refine((text) => !PHONE_LIKE.test(text), "must not contain a phone number")
    .refine((text) => !URL_LIKE.test(text), "must not contain a link");
}
