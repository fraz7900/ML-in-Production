/**
 * Every text of the practice-call screens (T-041 S7, plan 1.1 to 1.3 and 4). No other file writes one. None says that a
 * person declined, is offline or is busy, except the one "may be busy"; the waiting text is the same whether the other
 * person has been shown the request or not.
 */
import { TALK_PROMPTS, type TalkPromptId } from "../../projects/yaarian/packages/shared/dist/index.js";

import type { AskState } from "../practice/askMachine";
import type { Said } from "../practice/answerYes";
import { UNKNOWN_HANDLE } from "../../projects/yaarian/apps/mobile/src/viewmodel/handleBook";

/** Where no name can be read: the app's one fallback, "Someone". Never "Your friend". */
export const SOMEONE = UNKNOWN_HANDLE;

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  en: "English", ur: "Urdu", pa: "Punjabi", ar: "Arabic", es: "Spanish", fr: "French", hi: "Hindi", bn: "Bengali",
};

/** A code this app does not know stays as it is. */
export const languageName = (code: string): string => (Object.hasOwn(LANGUAGE_NAMES, code) ? LANGUAGE_NAMES[code]! : code);

export const promptSentence = (promptId: TalkPromptId, language: string): string =>
  TALK_PROMPTS[promptId].replace("{language}", languageName(language));

export const GENERIC_TEXT = "Something went wrong. Please try again.";
export const RATE_LIMITED_TEXT = "Too many tries. Please wait a moment.";

// The five words of the server. Without a name for the places that have none.
export const PRACTICE_OFF_TEXT = "Practice calls are not available to you right now.";
export const EMAIL_NOT_CONFIRMED_TEXT = "Confirm your email to ask for practice calls and to be asked.";
export const DAY_LIMIT_TEXT = "You have asked often in the last 24 hours. Please try again later.";
export const NOT_AVAILABLE_TEXT = "A practice call isn't possible right now.";
export const PERSON_LIMIT_TEXT = "You have already asked this person in the last 24 hours. Please try again later.";
export const notAvailableText = (name: string): string => `A practice call with ${name} isn't possible right now.`;
export const personLimitText = (name: string): string =>
  `You have already asked ${name} in the last 24 hours. Please try again later.`;

// Buttons.
export const CANCEL = "Cancel";
export const CLOSE = "Close";
export const TRY_AGAIN = "Try again";
export const CANCEL_IT = "Cancel it";
export const END_CALL = "End call";

// The asker: the profile, then the full screens.
export const PART_TITLE = "Practice call";
export const PART_HINT = "They get this sentence and your handle.";
/** The names of the two groups of choices, for a screen reader (F-T-041-2550). */
export const LANGUAGE_GROUP = "Language";
export const SENTENCE_GROUP = "Sentence";
export const ASK_BUTTON = "Ask for a practice call";
export const MICROPHONE_TEXT = "To talk, Yaarian needs your microphone. You can allow it in your phone's settings.";
export const SENDING_TEXT = "Sending your request…";
export const waitingText = (name: string): string =>
  `Waiting for ${name}. They may not see this right now. You can cancel at any time.`;
export const NO_CONNECTION_TEXT = "No connection. Trying again.";
export const NOT_SENT_TEXT = "We couldn't send your request just now. Please try again.";
export const noCallText = (name: string): string => `No practice call this time. ${name} may be busy.`;
export const OPEN_REQUEST_TEXT = "You already have an open request.";
export const CONFLICT_TEXT = "This isn't possible right now. You may be in a call on another device.";

/** What a refused ask says. */
export function refusalText(refusal: NonNullable<AskState["refusal"]>, name: string): string {
  switch (refusal) {
    case "not_available":
      return notAvailableText(name);
    case "person_limit":
      return personLimitText(name);
    case "day_limit":
      return DAY_LIMIT_TEXT;
    case "practice_off":
      return PRACTICE_OFF_TEXT;
    case "email_not_confirmed":
      return EMAIL_NOT_CONFIRMED_TEXT;
    case "rate_limited":
      return RATE_LIMITED_TEXT;
    case "open_request":
      return OPEN_REQUEST_TEXT;
    case "conflict":
      return CONFLICT_TEXT;
    case "failed":
      return GENERIC_TEXT;
  }
}

// The person who is asked.
export const cardTitle = (name: string): string => `${name} asks for a practice call`;
export const cardSpoken = (name: string): string => `${cardTitle(name)}.`;
// MICROPHONE_TEXT (above) is said on the card too, when a yes finds the microphone refused.
export const YES_BUTTON ="Yes, start the call";
export const NOT_NOW_BUTTON = "Not now";
export const REPORT_OR_BLOCK = "Report or block";
export const moreText = (more: number): string => `${more} more ${more === 1 ? "request" : "requests"}`;
export const IN_A_CALL_TEXT = "You can't accept while you are in another call.";
export const connectingToText = (name: string): string => `Connecting to ${name}…`;

/** What a yes that came to nothing says: never anything about the person who asked. */
export function saidText(said: Said): string {
  switch (said) {
    case "no_longer_open":
      return "This request is no longer open.";
    case "no_call":
      return "No practice call this time.";
    case "practice_off":
      return PRACTICE_OFF_TEXT;
    case "email_not_confirmed":
      return EMAIL_NOT_CONFIRMED_TEXT;
    case "setup_failed":
      return "The call could not be set up.";
  }
}

// The call.
export const CONNECTING_TEXT = "Connecting…";
export const lengthText = (minutes: number): string => `This call ends by itself after ${minutes} minutes.`;
export const TWO_MINUTES_TEXT = "About two minutes left.";
export const TIME_OVER_TEXT = "The time for this call is over.";
export const CALL_ENDED_TEXT = "The call ended.";

/** My switch in Settings (S7 P8c). */
export const PRACTICE_REQUESTS_LABEL = "Practice requests";
export const PRACTICE_REQUESTS_TEXT = "Others can ask you for a practice call. Friends can still call you when this is off.";
