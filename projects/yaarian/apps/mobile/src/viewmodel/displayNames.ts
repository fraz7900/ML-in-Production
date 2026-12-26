import type { ProfileCard } from "@yaarian/shared";

/** English names for every language code in `services/backend/src/catalog.ts`. */
export const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  en: "English",
  ur: "Urdu",
  pa: "Punjabi",
  ar: "Arabic",
  es: "Spanish",
  fr: "French",
  hi: "Hindi",
  bn: "Bengali",
};

/** Display name for a language code; falls back to the code itself when unknown. */
export function languageName(code: string): string {
  return LANGUAGE_NAMES[code] ?? code;
}

/** Display name for an interest slug: spaces and a leading capital letter. */
export function interestName(slug: string): string {
  const words = slug.replace(/[_-]+/g, " ").trim();
  return words === "" ? slug : words[0]!.toUpperCase() + words.slice(1);
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

/** Shared-interest and shared-language lines for search results and profiles. Empty when nothing is shared. */
export function commonLines(
  own: Pick<ProfileCard, "languages" | "interests"> | null,
  other: Pick<ProfileCard, "languages" | "interests">,
): string[] {
  if (own === null) return [];
  const lines: string[] = [];
  const sharedInterests = other.interests.filter((slug) => own.interests.includes(slug)).map(interestName);
  const sharedLanguages = other.languages.filter((code) => own.languages.includes(code)).map(languageName);
  if (sharedInterests.length > 0) lines.push(`You both like ${joinList(sharedInterests)}`);
  if (sharedLanguages.length > 0) lines.push(`You both speak ${joinList(sharedLanguages)}`);
  return lines;
}
