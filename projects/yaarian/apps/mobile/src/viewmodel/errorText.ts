import type { ApiErrorCode } from "../api/errors";
import { WARMUP_LOCKED_TEXT } from "./consent";

export const CALLS_UNAVAILABLE_TEXT = "This friend isn't taking calls right now";
const CANNOT_CALL_TEXT = "This call can't be made right now";
const GENERIC_TEXT = "Something went wrong. Please try again.";

/**
 * Friendly text for an API error code. Reasons that would reveal the friend's private toggle, their
 * receive-calls switch, their quiet hours, or a block all share one wording, so the text never says which.
 */
export function errorText(code: ApiErrorCode): string {
  switch (code) {
    case "not_warmed_up":
      return WARMUP_LOCKED_TEXT;
    case "no_mutual_consent":
    case "receiving_off":
    case "quiet_hours":
      return CALLS_UNAVAILABLE_TEXT;
    case "blocked":
    case "suspended":
    case "not_adult":
    case "not_friends":
    case "not_participant":
      return CANNOT_CALL_TEXT;
    case "ring_expired":
      return "The call wasn't answered in time";
    case "not_accepted":
      return "The call hasn't been accepted yet";
    case "unauthorized":
      return "Please sign in again";
    case "rate_limited":
      return "Too many tries. Please wait a moment.";
    case "network":
      return "Can't reach Yaarian. Check your connection.";
    case "bad_request":
    case "invalid_request":
    case "invalid_response":
    case "receipt_expired":
    case "not_found":
    case "conflict":
    case "internal":
      return GENERIC_TEXT;
  }
}
