import {
  INTRO_PROMPTS,
  MAX_INTERESTS,
  MAX_LANGUAGES,
  renderIntro,
  type DiscoveryPage,
  type DiscoveryQueryInput,
  type FriendRequestCreate,
  type IntroPromptId,
  type ProfileCard,
} from "@yaarian/shared";

import type { Catalog } from "../catalog";
import { interestInSentence, languageName } from "./displayNames";

export interface DiscoveryFilters {
  interests: readonly string[];
  languages: readonly string[];
}

export const EMPTY_FILTERS: DiscoveryFilters = { interests: [], languages: [] };

function toggled(list: readonly string[], value: string, allowed: readonly string[], max: number): readonly string[] {
  if (list.includes(value)) return list.filter((item) => item !== value);
  // Filters come from the server catalog only.
  return !allowed.includes(value) || list.length >= max ? list : [...list, value];
}

export function toggleInterest(filters: DiscoveryFilters, slug: string, catalog: Catalog): DiscoveryFilters {
  return { ...filters, interests: toggled(filters.interests, slug, catalog.interests, MAX_INTERESTS) };
}

export function toggleLanguage(filters: DiscoveryFilters, code: string, catalog: Catalog): DiscoveryFilters {
  return { ...filters, languages: toggled(filters.languages, code, catalog.languages, MAX_LANGUAGES) };
}

/** Browsing needs at least one filter (DiscoveryQuery refuses an unfiltered list). */
export function canBrowse(filters: DiscoveryFilters): boolean {
  return filters.interests.length + filters.languages.length > 0;
}

export function discoveryQuery(filters: DiscoveryFilters, cursor?: string): DiscoveryQueryInput | null {
  if (!canBrowse(filters)) return null;
  return {
    interests: [...filters.interests],
    languages: [...filters.languages],
    ...(cursor === undefined ? {} : { cursor }),
  };
}

export interface DiscoveryListState {
  items: readonly ProfileCard[];
  nextCursor: string | null;
}

export const EMPTY_DISCOVERY: DiscoveryListState = { items: [], nextCursor: null };

/** Appends a page in server order, dropping accounts already listed. */
export function appendPage(state: DiscoveryListState, page: DiscoveryPage): DiscoveryListState {
  const seen = new Set(state.items.map((item) => item.accountId));
  const fresh = page.items.filter((item) => !seen.has(item.accountId));
  return { items: [...state.items, ...fresh], nextCursor: page.nextCursor };
}

export interface IntroChoice {
  key: string;
  label: string;
  selection: Pick<FriendRequestCreate, "introPromptId" | "introLanguage" | "introInterest">;
}

type OwnProfile = Pick<ProfileCard, "languages" | "interests">;

function choicesFor(promptId: IntroPromptId, own: OwnProfile): IntroChoice[] {
  const { placeholder } = INTRO_PROMPTS[promptId];
  if (placeholder === null) {
    const selection = { introPromptId: promptId };
    return [{ key: promptId, label: renderIntro(selection), selection }];
  }
  const values = placeholder === "language" ? own.languages : own.interests;
  return values.map((value) => {
    const selection =
      placeholder === "language"
        ? { introPromptId: promptId, introLanguage: value }
        : { introPromptId: promptId, introInterest: value };
    return { key: `${promptId}:${value}`, label: safeIntroText(selection), selection };
  });
}

export const UNKNOWN_INTRO_TEXT = "Would like to connect";

export function isQuestionPrompt(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(INTRO_PROMPTS, id) && INTRO_PROMPTS[id as IntroPromptId].kind === "question";
}

export function safeIntroText(selection: { introPromptId: string; introLanguage?: string | undefined; introInterest?: string | undefined }): string {
  if (!Object.prototype.hasOwnProperty.call(INTRO_PROMPTS, selection.introPromptId)) return UNKNOWN_INTRO_TEXT;
  const id = selection.introPromptId as IntroPromptId;
  const rendered = renderIntro({ ...selection, introPromptId: id });
  if (selection.introLanguage !== undefined) return rendered.replace(selection.introLanguage, languageName(selection.introLanguage));
  if (selection.introInterest !== undefined) return rendered.replace(selection.introInterest, interestInSentence(selection.introInterest));
  return rendered;
}

/**
 * The fixed intro prompts the user may send. Placeholder prompts are offered only with the USER'S OWN
 * languages/interests (the server re-checks with `introUsesSenderProfile`); with no known profile only
 * the placeholder-free prompts remain. There is no free-text option.
 */
export function introChoices(own: OwnProfile | null): readonly IntroChoice[] {
  const ids = Object.keys(INTRO_PROMPTS) as IntroPromptId[];
  return ids.flatMap((id) => choicesFor(id, own ?? { languages: [], interests: [] }));
}

export function helloChoices(own: OwnProfile | null, callsEnabled: boolean): readonly IntroChoice[] {
  return introChoices(own).filter((choice) => {
    const id = choice.selection.introPromptId;
    return INTRO_PROMPTS[id].kind === "hello" && (callsEnabled || id !== "voice_later");
  });
}

export function questionChoices(): readonly IntroChoice[] {
  const ids = (Object.keys(INTRO_PROMPTS) as IntroPromptId[]).filter((id) => INTRO_PROMPTS[id].kind === "question");
  return ids.flatMap((id) => choicesFor(id, { languages: [], interests: [] }));
}
