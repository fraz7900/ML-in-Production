import { z } from "zod";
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
export declare const InterestSlug: z.ZodString;
export type InterestSlug = z.infer<typeof InterestSlug>;
/** ISO 639 language code (2-3 lowercase letters), e.g. `ur`, `en`, `pa`. No region (not location). */
export declare const LanguageCode: z.ZodString;
export type LanguageCode = z.infer<typeof LanguageCode>;
export declare const MAX_INTERESTS = 10;
export declare const MAX_LANGUAGES = 5;
/** The only profile shape other users ever see. */
export declare const ProfileCard: z.ZodObject<{
    accountId: z.ZodString;
    handle: z.ZodString;
    interests: z.ZodArray<z.ZodString>;
    languages: z.ZodArray<z.ZodString>;
    bio: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type ProfileCard = z.infer<typeof ProfileCard>;
/**
 * `PUT /v1/me/profile`; the answer is the new ProfileCard. `bio`: a text replaces the old one, `null` takes it away, and
 * without the key it stays as it is. An app sends the key ONLY if the person changed the bio in this form: what was read
 * earlier may be out of date (staff can empty a bio), or stored under an earlier rule that this app would refuse.
 */
export declare const ProfileUpdate: z.ZodObject<{
    interests: z.ZodArray<z.ZodString>;
    languages: z.ZodArray<z.ZodString>;
    bio: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, z.core.$strict>;
export type ProfileUpdate = z.infer<typeof ProfileUpdate>;
export declare const DISCOVERY_PAGE_DEFAULT = 20;
export declare const DISCOVERY_PAGE_MAX = 50;
export declare const DiscoveryQuery: z.ZodObject<{
    interests: z.ZodDefault<z.ZodArray<z.ZodString>>;
    languages: z.ZodDefault<z.ZodArray<z.ZodString>>;
    cursor: z.ZodOptional<z.ZodString>;
    limit: z.ZodDefault<z.ZodInt>;
}, z.core.$strict>;
export type DiscoveryQuery = z.infer<typeof DiscoveryQuery>;
export type DiscoveryQueryInput = z.input<typeof DiscoveryQuery>;
export declare const DiscoveryPage: z.ZodObject<{
    items: z.ZodArray<z.ZodObject<{
        accountId: z.ZodString;
        handle: z.ZodString;
        interests: z.ZodArray<z.ZodString>;
        languages: z.ZodArray<z.ZodString>;
        bio: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    nextCursor: z.ZodNullable<z.ZodString>;
}, z.core.$strict>;
export type DiscoveryPage = z.infer<typeof DiscoveryPage>;
