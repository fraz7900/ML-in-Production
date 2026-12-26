import { z } from "zod";
/**
 * Schema for a server-generated random id `<prefix>_<base64url>`. The prefix makes id kinds
 * non-interchangeable (a FriendshipId never validates as an AccountId); the body carries no meaning.
 */
export declare function opaqueId<const P extends string>(prefix: P): z.ZodString;
export declare const AccountId: z.ZodString;
export type AccountId = z.infer<typeof AccountId>;
export declare const FriendRequestId: z.ZodString;
export type FriendRequestId = z.infer<typeof FriendRequestId>;
export declare const FriendshipId: z.ZodString;
export type FriendshipId = z.infer<typeof FriendshipId>;
export declare const MessageId: z.ZodString;
export type MessageId = z.infer<typeof MessageId>;
export declare const CallId: z.ZodString;
export type CallId = z.infer<typeof CallId>;
export declare const ReportId: z.ZodString;
export type ReportId = z.infer<typeof ReportId>;
/** Per-signaling-frame id, echoed as `refEventId` in a resulting error. */
export declare const EventId: z.ZodString;
export type EventId = z.infer<typeof EventId>;
/** Opaque pagination cursor issued by the server. */
export declare const Cursor: z.ZodString;
export type Cursor = z.infer<typeof Cursor>;
/**
 * User-chosen display handle, e.g. `chai_lover`. 3-20 chars: a letter first, then letters, digits or
 * `_`, with at most 4 digits in total. That leaves no room for an email (`@`, `.`), an IP address
 * (`.`, `:`) or a phone number (too few digits). A handle is a user-chosen pseudonym: a schema cannot
 * tell a real name (`Jane_Smith`) from a nickname, so the app must advise against real names and the
 * backend must moderate handles. Uniqueness is server-side.
 */
export declare const DisplayHandle: z.ZodString;
export type DisplayHandle = z.infer<typeof DisplayHandle>;
/**
 * ISO 8601 UTC timestamp with a `Z` offset and at most millisecond precision, e.g.
 * `2026-12-16T23:59:59Z` or `2026-12-16T23:59:59.123Z`. Longer fractions are rejected: they add nothing
 * the contract uses, and some runtimes' `Date.parse` misreads them (Node 24 parses `.000900000000Z` as
 * 900 ms).
 */
export declare const UtcTimestamp: z.ZodISODateTime;
export type UtcTimestamp = z.infer<typeof UtcTimestamp>;
/** A UtcTimestamp as integer milliseconds since the epoch (exact, given millisecond precision). */
export declare function utcMillis(timestamp: UtcTimestamp): number;
/**
 * Server-side generator for every opaque id: `<prefix>_` + 144 random bits (24 base64url chars) from
 * the platform CSPRNG. The backend MUST mint ids (accounts, calls, per-call participant identities,
 * ...) only with this function, never by deriving them from other ids, so each call gets a fresh,
 * unlinkable participant identity. A schema can check the format, not freshness.
 */
export declare function newOpaqueId<const P extends string>(prefix: P): `${P}_${string}`;
