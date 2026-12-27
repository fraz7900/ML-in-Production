import type { ApiErrorCode } from "../api/errors";
import { WARMUP_LOCKED_TEXT } from "./consent";
import {
  DAY_LIMIT_TEXT, EMAIL_NOT_CONFIRMED_TEXT, GENERIC_TEXT, NOT_AVAILABLE_TEXT, PERSON_LIMIT_TEXT, PRACTICE_OFF_TEXT,
  RATE_LIMITED_TEXT,
} from "./practiceTexts";
import { UPDATE_LINE } from "./updateTexts";

export const CALLS_UNAVAILABLE_TEXT = "This friend isn't taking calls right now";
const CANNOT_CALL_TEXT = "This call can't be made right now";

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
    // Practice calls (T-041 S7). No name here: the texts that name a person are with the practice screens.
    case "not_available":
      return NOT_AVAILABLE_TEXT;
    case "email_not_confirmed":
      return EMAIL_NOT_CONFIRMED_TEXT;
    case "practice_off":
      return PRACTICE_OFF_TEXT;
    case "day_limit":
      return DAY_LIMIT_TEXT;
    case "person_limit":
      return PERSON_LIMIT_TEXT;
    case "rate_limited":
      return RATE_LIMITED_TEXT;
    case "network":
      return "Can't reach Yaarian. Check your connection.";
    case "client_too_old":
      return UPDATE_LINE;
    case "bad_request":
    case "invalid_request":
    case "invalid_response":
    case "receipt_expired":
    case "not_found":
    case "conflict":
    case "internal":
    case "invitation_required":
      return GENERIC_TEXT;
  }
}
