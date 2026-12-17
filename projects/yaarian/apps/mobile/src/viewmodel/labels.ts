/**
 * Every user-facing label of the discovery and profile flow, in one list so a test can prove the product
 * surface has no random, shuffle, next-person, match or "talk now" control (PROJECT.md: no random or
 * anonymous path anywhere).
 */
export const DISCOVERY_LABELS = {
  title: "Find friends",
  filterHint: "Pick at least one interest or language, then browse.",
  interestsHeading: "Interests",
  languagesHeading: "Languages",
  search: "Browse",
  loadMore: "Show more",
  empty: "No one fits these filters yet.",
  sendRequest: "Send friend request",
  chooseIntro: "Choose an intro",
  report: "Report",
  block: "Block",
  back: "Back",
} as const;

export const FORBIDDEN_SURFACE_WORDS = /random|roulette|shuffle|next ?person|talk now|match(?:ing|maker)?|queue/i;
