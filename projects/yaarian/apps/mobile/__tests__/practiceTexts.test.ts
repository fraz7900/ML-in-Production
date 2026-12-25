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
  ["es", "Spanish"], ["fr", "French"], ["hi", "Hindi"], ["bn", "Bengali"],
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
