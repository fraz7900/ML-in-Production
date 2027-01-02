// T-041 S7 P7t: the texts of the practice screens.
import { LanguageCode, TALK_PROMPTS, TalkRefusalCode } from "@yaarian/shared";

import { errorText } from "../src/viewmodel/errorText";
import { UNKNOWN_HANDLE } from "../src/viewmodel/handleBook";
import * as texts from "../src/viewmodel/practiceTexts";

const NAME = "chai_lover";

/** Every text there is, with a name, a number and each word put in. */
function all(): string[] {
  const constants: string[] = Object.values(texts).flatMap((value: unknown) => (typeof value === "string" ? [value] : []));
  const named = [
    texts.notAvailableText, texts.personLimitText, texts.waitingText, texts.noCallText, texts.cardTitle, texts.cardSpoken,
    texts.connectingToText,
  ].map((text) => text(NAME));
  const refusals = ([...TalkRefusalCode.options, "rate_limited", "open_request", "conflict", "failed"] as const)
    .map((refusal) => texts.refusalText(refusal, NAME));
  const said = (["no_longer_open", "no_call", "practice_off", "email_not_confirmed", "setup_failed"] as const).map(texts.saidText);
  const prompts = Object.keys(TALK_PROMPTS).map((id) => texts.promptSentence(id as never, "ur"));
  return [...constants, ...named, ...refusals, ...said, ...prompts, texts.moreText(2), texts.lengthText(30)];
}

it("holds the user's three sentences letter by letter", () => {
  expect([texts.waitingText(NAME), texts.NOT_SENT_TEXT, texts.PRACTICE_OFF_TEXT]).toEqual([
    "Waiting for chai_lover. They may not see this right now. You can cancel at any time.",
    "We couldn't send your request just now. Please try again.",
    "Practice calls are not available to you right now.",
  ]);
});

it("F-T-041-2471: holds every sentence of the plan word for word", () => {
  const n = NAME;
  expect([
    texts.PART_TITLE, texts.PART_HINT, texts.ASK_BUTTON, texts.MICROPHONE_TEXT, texts.SENDING_TEXT, texts.waitingText(n),
    texts.NO_CONNECTION_TEXT, texts.NOT_SENT_TEXT, texts.noCallText(n), texts.cardTitle(n), texts.cardSpoken(n),
    texts.YES_BUTTON, texts.NOT_NOW_BUTTON, texts.REPORT_OR_BLOCK, texts.moreText(1), texts.IN_A_CALL_TEXT,
    texts.connectingToText(n), texts.CANCEL_IT, texts.lengthText(30), texts.TWO_MINUTES_TEXT, texts.TIME_OVER_TEXT,
    texts.CALL_ENDED_TEXT, texts.CONNECTING_TEXT, texts.CANCEL, texts.CLOSE, texts.TRY_AGAIN, texts.END_CALL,
  ]).toEqual([
    "Practice call", "They get this sentence and your handle.", "Ask for a practice call",
    "To talk, Yaarian needs your microphone. You can allow it in your phone's settings.", "Sending your request…",
    "Waiting for chai_lover. They may not see this right now. You can cancel at any time.", "No connection. Trying again.",
    "We couldn't send your request just now. Please try again.", "No practice call this time. chai_lover may be busy.",
    "chai_lover asks for a practice call", "chai_lover asks for a practice call.", "Yes, start the call", "Not now",
    "Report or block", "1 more request", "You can't accept while you are in another call.", "Connecting to chai_lover…",
    "Cancel it", "This call ends by itself after 30 minutes.", "About two minutes left.", "The time for this call is over.",
    "The call ended.", "Connecting…", "Cancel", "Close", "Try again", "End call",
  ]);
});

it("F-T-041-2471: every refusal and every end of a yes has its own words", () => {
  const refusals = ([...TalkRefusalCode.options, "rate_limited", "open_request", "conflict", "failed"] as const)
    .map((refusal) => [refusal, texts.refusalText(refusal, NAME)] as const);
  expect(Object.fromEntries(refusals)).toEqual({
    not_available: "A practice call with chai_lover isn't possible right now.",
    person_limit: "You have already asked chai_lover in the last 24 hours. Please try again later.",
    day_limit: "You have asked often in the last 24 hours. Please try again later.",
    practice_off: "Practice calls are not available to you right now.",
    email_not_confirmed: "Confirm your email to ask for practice calls and to be asked.",
    rate_limited: "Too many tries. Please wait a moment.",
    open_request: "You already have an open request.",
    conflict: "This isn't possible right now. You may be in a call on another device.",
    failed: "Something went wrong. Please try again.",
  });
  const said = ["no_longer_open", "no_call", "practice_off", "email_not_confirmed", "setup_failed"] as const;
  expect(said.map(texts.saidText)).toEqual([
    "This request is no longer open.", "No practice call this time.", "Practice calls are not available to you right now.",
    "Confirm your email to ask for practice calls and to be asked.", "The call could not be set up.",
  ]);
});

it("F-T-041-2471: keeps the words for a friend who takes no calls", () => {
  expect((["quiet_hours", "not_friends"] as const).map(errorText)).toEqual([
    "This friend isn't taking calls right now", "This call can't be made right now",
  ]);
});

it("says of nobody that they declined or are offline, and that they may be busy in one text only", () => {
  expect(all().filter((text) => /declin|offline|reject|refus/i.test(text))).toEqual([]);
  expect(all().filter((text) => /busy/i.test(text))).toEqual(["No practice call this time. chai_lover may be busy."]);
  expect(all().filter((text) => /your friend|tomorrow/i.test(text))).toEqual([]);
});

it("can only say the same while waiting, shown or held: the name is all it knows", () => {
  expect(texts.waitingText).toHaveLength(1);
});

it("says nothing of the asker after a yes that came to nothing", () => {
  expect(texts.saidText("no_call")).toBe("No practice call this time.");
});

it("says the server's five words as errorText does, with the name where there is one", () => {
  for (const word of TalkRefusalCode.options) {
    const named = word === "not_available" || word === "person_limit";
    expect(named ? errorText(word) : texts.refusalText(word, NAME)).toBe(errorText(word));
    if (named) expect(texts.refusalText(word, NAME)).toContain(NAME);
  }
});

it.each([
  ["en", "English"], ["ur", "Urdu"], ["pa", "Punjabi"], ["ar", "Arabic"],
  ["es", "Spanish"], ["fr", "French"], ["hi", "Hindi"], ["bn", "Bengali"], ["zh", "Chinese (Mandarin)"],
])("names the language %s", (code, name) => {
  expect(texts.languageName(LanguageCode.parse(code))).toBe(name);
});

it("shows a code it does not know as it is", () => {
  expect([texts.languageName("sv"), texts.languageName("toString")]).toEqual(["sv", "toString"]);
});

it("fills the sentence with the language's name", () => {
  expect(texts.promptSentence("practice_short", "ur")).toBe("Do you have a few minutes to practise Urdu?");
});

it("counts the others plainly, and uses the same fallback name as the rest of the app", () => {
  expect([texts.moreText(1), texts.moreText(2), texts.SOMEONE]).toEqual(["1 more request", "2 more requests", UNKNOWN_HANDLE]);
});
