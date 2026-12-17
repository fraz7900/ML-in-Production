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
 * (`.`, `:`) or a phone number (too few digits). A handle is a user-chosen pseudonym: a schema cannot
 * tell a real name (`Jane_Smith`) from a nickname, so the app must advise against real names and the
 * backend must moderate handles. Uniqueness is server-side.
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

const MAX_STRANGER_TEXT_DIGITS = 6;

/**
 * Structural detectors (no allowlists of TLDs or schemes), applied to NFKC-folded text so look-alikes
 * such as fullwidth digits `１２３` become ASCII first.
 */
const CONTACT_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // email shapes and social handles
  [/@/u, "an email address or handle"],
  // phone-like digit runs, separators allowed (7+ digits)
  [/(?:\p{Nd}[\s()./-]*){7,}/u, "a phone number"],
  // IPv4
  [/\d{1,3}(?:\.\d{1,3}){3}/u, "an IP address"],
  // IPv6, including compressed (`::1`, `fe80::1`) and bracketed (`[::1]`) forms: 2+ colons in a hex run
  [/(?:[0-9a-f]{0,4}:){2,}[0-9a-f]{0,4}/iu, "an IP address"],
  // coordinates: `31.52, 74.35` or degree notation `31°31'N`
  [/-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+|\d{1,3}\s*°/u, "coordinates"],
  // any URI scheme directly followed by content: `geo:`, `tel:`, `https:`, `signal:` ...
  [/\b\p{L}[\p{L}\p{N}+.-]*:(?=[^\s])/u, "a link"],
  // any domain-like token: label(.label)*.tld for any alphabetic TLD of 2+ letters
  [/[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)*\.\p{L}{2,}\b/u, "a link"],
];

/** NFKC folds look-alikes into ASCII before any check runs. */
const fold = (text: string) => text.normalize("NFKC");
const digitCount = (folded: string) => folded.match(/\p{Nd}/gu)?.length ?? 0;

/** Returns what kind of contact detail `text` contains, or null if none is detected. */
export function findContactDetail(text: string): string | null {
  const folded = fold(text);
  if (digitCount(folded) > MAX_STRANGER_TEXT_DIGITS) return "a phone number";
  const hit = CONTACT_PATTERNS.find(([pattern]) => pattern.test(folded));
  return hit ? hit[1] : null;
}

/**
 * Bounded prose shown to someone who is NOT yet a friend (friend-request intros). It must not carry
 * contact or network details to a stranger before they accept, detected by structure: `@`, more than
 * 6 digits or a phone-like run, IPv4/IPv6 (incl. `[::1]`), coordinates, any `scheme:` and any
 * domain-like `label.tld`. Real names or places in prose cannot be detected by a schema; the backend
 * moderates intros (see PROJECT.md). Chat between accepted friends is intentionally NOT filtered.
 */
export function strangerSafeText(maxLength: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .superRefine((text, ctx) => {
      const found = findContactDetail(text);
      if (found !== null) ctx.addIssue({ code: "custom", message: `must not contain ${found}` });
    });
}

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"; // pragma: allowlist secret (RFC 4648 alphabet)
const OPAQUE_ID_RANDOM_BYTES = 18;

/**
 * Server-side generator for every opaque id: `<prefix>_` + 144 random bits (24 base64url chars) from
 * the platform CSPRNG. The backend MUST mint ids (accounts, calls, per-call participant identities,
 * ...) only with this function, never by deriving them from other ids, so each call gets a fresh,
 * unlinkable participant identity. A schema can check the format, not freshness.
 */
export function newOpaqueId<const P extends string>(prefix: P): `${P}_${string}` {
  const bytes = new Uint8Array(OPAQUE_ID_RANDOM_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  let body = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    body += BASE64URL_ALPHABET[(n >> 18) & 63]! + BASE64URL_ALPHABET[(n >> 12) & 63]!;
    body += BASE64URL_ALPHABET[(n >> 6) & 63]! + BASE64URL_ALPHABET[n & 63]!;
  }
  return `${prefix}_${body}`;
}
