import { InterestSlug, LanguageCode, ProfileUpdate } from "@yaarian/shared";
import { z } from "zod";

const MAX_CATALOG_ENTRIES = 200;

/** `GET /v1/catalog` (no auth): the ONLY interests and languages a profile or a filter may use. */
export const Catalog = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_CATALOG_ENTRIES),
  languages: z.array(LanguageCode).max(MAX_CATALOG_ENTRIES),
});
export type Catalog = z.infer<typeof Catalog>;

export { ProfileUpdate };
