import { MAX_INTERESTS, MAX_LANGUAGES } from "@yaarian/shared";

import { ProfileUpdate, type Catalog } from "../catalog";

export interface ProfileDraft {
  interests: readonly string[];
  languages: readonly string[];
}

export const EMPTY_PROFILE_DRAFT: ProfileDraft = { interests: [], languages: [] };

export const PROFILE_SETUP_HINT = `Pick 1 to ${MAX_LANGUAGES} languages and up to ${MAX_INTERESTS} interests. Friends and people browsing can see them.`;

function toggled(selected: readonly string[], value: string, allowed: readonly string[], max: number): readonly string[] {
  if (selected.includes(value)) return selected.filter((item) => item !== value);
  // Only catalog entries can be picked, and never more than the limit.
  if (!allowed.includes(value) || selected.length >= max) return selected;
  return [...selected, value];
}

export function toggleDraftInterest(draft: ProfileDraft, slug: string, catalog: Catalog): ProfileDraft {
  return { ...draft, interests: toggled(draft.interests, slug, catalog.interests, MAX_INTERESTS) };
}

export function toggleDraftLanguage(draft: ProfileDraft, code: string, catalog: Catalog): ProfileDraft {
  return { ...draft, languages: toggled(draft.languages, code, catalog.languages, MAX_LANGUAGES) };
}

/** The request body, or null while the draft is not valid (at least one language, all from the catalog). */
export function buildProfileUpdate(draft: ProfileDraft, catalog: Catalog): ProfileUpdate | null {
  const fromCatalog =
    draft.languages.every((code) => catalog.languages.includes(code)) &&
    draft.interests.every((slug) => catalog.interests.includes(slug));
  if (!fromCatalog) return null;
  const parsed = ProfileUpdate.safeParse({ interests: [...draft.interests], languages: [...draft.languages] });
  return parsed.success ? parsed.data : null;
}
