/**
 * Every user-facing label of the discovery and profile flow, in one list so a test can prove the product
 * surface offers only filtered browsing and an explicit friend request (PROJECT.md: no pairing of strangers).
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

