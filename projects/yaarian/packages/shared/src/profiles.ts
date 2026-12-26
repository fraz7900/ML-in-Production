import { z } from "zod";

import { Bio, StoredBio } from "./bio.js";
import { AccountId, Cursor, DisplayHandle } from "./common.js";

/**
 * Profiles and discovery: `GET /v1/discovery`.
 *
 * Discovery is filtered browsing, never random pairing: the user must pick at least one interest or
 * language, results come back in a stable server order with a cursor, and contact only starts with an
 * explicit friend request (friends.ts). There is no queue, shuffle, roulette or "talk now" contract.
 */

/**
 * Interest slug from the server's catalog, e.g. `cricket`, `urdu-poetry`. Letters and hyphens only
 * (no digits, so no phone numbers); the backend must also reject slugs that are not in its catalog.
 */
export const InterestSlug = z
  .string()
  .regex(/^[a-z](?:[a-z]|-(?=[a-z])){1,31}$/, "must be a catalog interest slug");
export type InterestSlug = z.infer<typeof InterestSlug>;

/** ISO 639 language code (2-3 lowercase letters), e.g. `ur`, `en`, `pa`. No region (not location). */
export const LanguageCode = z.string().regex(/^[a-z]{2,3}$/, "must be an ISO 639 language code");
export type LanguageCode = z.infer<typeof LanguageCode>;

export const MAX_INTERESTS = 10;
export const MAX_LANGUAGES = 5;

/** The only profile shape other users ever see. */
export const ProfileCard = z.strictObject({
  accountId: AccountId,
  handle: DisplayHandle,
  interests: z.array(InterestSlug).max(MAX_INTERESTS),
  languages: z.array(LanguageCode).min(1).max(MAX_LANGUAGES),
  /** Left out when the person has written none. Shown as plain text and as the person's own words, never as the app's. */
  bio: StoredBio.optional(),
});
export type ProfileCard = z.infer<typeof ProfileCard>;

/**
 * `PUT /v1/me/profile`; the answer is the new ProfileCard. `bio`: a text replaces the old one, `null` takes it away, and
 * without the key it stays as it is. An app sends the key ONLY if the person changed the bio in this form: what was read
 * earlier may be out of date (staff can empty a bio), or stored under an earlier rule that this app would refuse.
 */
export const ProfileUpdate = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_INTERESTS),
  languages: z.array(LanguageCode).min(1).max(MAX_LANGUAGES),
  bio: Bio.nullable().optional(),
});
export type ProfileUpdate = z.infer<typeof ProfileUpdate>;

export const DISCOVERY_PAGE_DEFAULT = 20;
export const DISCOVERY_PAGE_MAX = 50;

export const DiscoveryQuery = z
  .strictObject({
    interests: z.array(InterestSlug).max(MAX_INTERESTS).default([]),
    languages: z.array(LanguageCode).max(MAX_LANGUAGES).default([]),
    cursor: Cursor.optional(),
    limit: z.int().min(1).max(DISCOVERY_PAGE_MAX).default(DISCOVERY_PAGE_DEFAULT),
  })
  .refine(
    (query) => query.interests.length + query.languages.length > 0,
    "discovery needs at least one interest or language filter",
  );
export type DiscoveryQuery = z.infer<typeof DiscoveryQuery>;
export type DiscoveryQueryInput = z.input<typeof DiscoveryQuery>;

export const DiscoveryPage = z.strictObject({
  items: z.array(ProfileCard).max(DISCOVERY_PAGE_MAX),
  nextCursor: Cursor.nullable(),
});
export type DiscoveryPage = z.infer<typeof DiscoveryPage>;
