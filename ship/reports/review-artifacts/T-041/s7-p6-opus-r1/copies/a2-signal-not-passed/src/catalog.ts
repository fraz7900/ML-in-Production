import { InterestSlug, LanguageCode, MAX_INTERESTS, MAX_LANGUAGES } from "@yaarian/shared";
import { z } from "zod";

const MAX_CATALOG_ENTRIES = 200;

/** `GET /v1/catalog` (no auth): the ONLY interests and languages a profile or a filter may use. */
export const Catalog = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_CATALOG_ENTRIES),
  languages: z.array(LanguageCode).max(MAX_CATALOG_ENTRIES),
});
export type Catalog = z.infer<typeof Catalog>;

/** `PUT /v1/me/profile` body: 1-5 languages and up to 10 interests, catalog-checked by the server. */
export const ProfileUpdate = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_INTERESTS),
  languages: z.array(LanguageCode).min(1).max(MAX_LANGUAGES),
});
export type ProfileUpdate = z.infer<typeof ProfileUpdate>;
