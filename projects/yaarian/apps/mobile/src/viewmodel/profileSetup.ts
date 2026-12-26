import { BIO_MAX_LENGTH, MAX_INTERESTS, MAX_LANGUAGES, bioLength, bioProblem, tidyBio, type BioProblem, type ProfileCard } from "@yaarian/shared";

import { ProfileUpdate, type Catalog } from "../catalog";

export interface ProfileDraft {
  interests: readonly string[];
  languages: readonly string[];
  bio?: string;
}

export const EMPTY_PROFILE_DRAFT: ProfileDraft = { interests: [], languages: [] };

export const PROFILE_SETUP_HINT = `Pick 1 to ${MAX_LANGUAGES} languages and up to ${MAX_INTERESTS} interests. Friends and people browsing can see them.`;
export const BIO_FIELD_LABEL = "About you";
export const BIO_FIELD_HINT =
  "A few words. Everybody who finds you can read this. Please leave out your full name and where you live.";
export const BIO_PROBLEM_TEXT: Readonly<Record<BioProblem, string>> = {
  too_long: "That is too long. Please make it shorter.",
  contact: "Please leave out links, addresses and phone numbers. You can share them in a chat with a friend.",
  characters: "This text has signs that cannot be shown. Please type it again.",
};

export function bioCountText(raw: string): string {
  return `${bioLength(tidyBio(raw))} of ${BIO_MAX_LENGTH}`;
}

export function draftFromProfile(profile: Pick<ProfileCard, "interests" | "languages" | "bio">): ProfileDraft {
  return { interests: [...profile.interests], languages: [...profile.languages], bio: profile.bio ?? "" };
}

export function validateBioDraft(raw: string): { ok: true; bio: string | null } | { ok: false; problem: BioProblem; message: string } {
  const tidy = tidyBio(raw);
  if (tidy === "") return { ok: true, bio: null };
  const problem = bioProblem(tidy);
  return problem === null ? { ok: true, bio: tidy } : { ok: false, problem, message: BIO_PROBLEM_TEXT[problem] };
}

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

/** The request body, or null while the draft is not valid (at least one language, all from the catalog, valid bio when changed). */
export function buildProfileUpdate(draft: ProfileDraft, catalog: Catalog, bioChanged = true): ProfileUpdate | null {
  const fromCatalog =
    draft.languages.every((code) => catalog.languages.includes(code)) &&
    draft.interests.every((slug) => catalog.interests.includes(slug));
  if (!fromCatalog) return null;
  const bio = !bioChanged || draft.bio === undefined ? undefined : validateBioDraft(draft.bio);
  if (bio !== undefined && !bio.ok) return null;
  const payload = { interests: [...draft.interests], languages: [...draft.languages], ...(bio === undefined ? {} : { bio: bio.bio }) };
  const parsed = ProfileUpdate.safeParse(payload);
  return parsed.success ? parsed.data : null;
}
