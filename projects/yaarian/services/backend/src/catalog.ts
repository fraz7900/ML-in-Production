export const INTERESTS = ["cricket", "urdu-poetry", "chess", "cycling", "cooking", "gardening", "music", "reading"];
export const LANGUAGES = ["en", "ur", "pa", "ar", "es", "fr", "hi", "bn", "zh"];

export function usesCatalog(interests: readonly string[], languages: readonly string[]): boolean {
  return interests.every((value) => INTERESTS.includes(value)) && languages.every((value) => LANGUAGES.includes(value));
}

// A small M1 deny list catches obvious forms only. It cannot identify arbitrary names,
// alternate spellings, transliteration, or personal details implied by context.
const nameOrPlace = /\b(?:jane\s*smith|john\s*doe|john\s*smith|maria\s*garcia|new\s*york|new\s*delhi|karachi|lahore|islamabad|london|paris|toronto|mumbai|dubai|pakistan|india)\b/i;

export function containsObviousNameOrPlace(text: string): boolean {
  return nameOrPlace.test(text.normalize("NFKC").replace(/[_-]/g, " ").replace(/\d+/g, " "));
}
