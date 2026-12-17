/**
 * Starter suggestions for the discovery filters. ASSUMED: the server has no catalog endpoint in the
 * contract yet; it rejects slugs it does not know, so these are only convenient taps, not authority.
 */
export const INTEREST_SUGGESTIONS = ["cricket", "urdu-poetry", "cooking", "travel", "music", "movies", "books", "football"] as const;
export const LANGUAGE_SUGGESTIONS = ["ur", "en", "pa", "hi", "bn", "ps"] as const;
