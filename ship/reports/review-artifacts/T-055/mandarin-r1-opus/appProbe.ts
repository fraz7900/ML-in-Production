// Reviewer O: every sentence and name of the app, the head against the base, and zh in all of them.
import { INTRO_PROMPTS, TALK_PROMPTS, type IntroPromptId, type TalkPromptId } from "@yaarian/shared";

import * as head from "../src/viewmodel/displayNames";
import { openerLine } from "../src/viewmodel/chat";
import { introChoices, safeIntroText } from "../src/viewmodel/discovery";
import { askPart } from "../src/viewmodel/practiceAsk";
import * as practice from "../src/viewmodel/practiceTexts";
import * as base from "../src/viewmodel/baseDisplayNames";
import * as basePractice from "../src/viewmodel/basePracticeTexts";

const OLD = ["en", "ur", "pa", "ar", "es", "fr", "hi", "bn"];
const INTERESTS = ["cricket", "urdu-poetry", "chess", "cycling", "cooking", "gardening", "music", "reading"];
const MORE = ["old_film_songs", "hindi-films", "french_food", "learning-english", "bengali_sweets", "arabic-calligraphy",
  "mandarin-oranges", "a-b(c)", "", "--", "spanish-and-french"];

it("leaves the eight older names, every interest and every sentence as on the base", () => {
  let compared = 0;
  const same = (one: unknown, two: unknown) => { compared += 1; expect(one).toEqual(two); };
  for (const code of [...OLD, "zz", "ps"]) {
    same(head.languageName(code), base.languageName(code));
    same(practice.languageName(code), basePractice.languageName(code));
    for (const id of Object.keys(TALK_PROMPTS) as TalkPromptId[]) same(practice.promptSentence(id, code), basePractice.promptSentence(id, code));
    same(head.commonLines({ languages: [code], interests: INTERESTS }, { languages: [code], interests: INTERESTS }),
      base.commonLines({ languages: [code], interests: INTERESTS }, { languages: [code], interests: INTERESTS }));
  }
  for (const slug of [...INTERESTS, ...MORE]) {
    same(head.interestName(slug), base.interestName(slug));
    same(head.interestInSentence(slug), base.interestInSentence(slug));
  }
  expect(compared).toBeGreaterThan(80);
});

it("never shows the code zh in a sentence, a choice, an opener or the ask panel", () => {
  const own = { languages: ["zh"], interests: ["chess"] };
  const said = [
    ...introChoices(own).map((choice) => choice.label),
    ...(Object.keys(INTRO_PROMPTS) as IntroPromptId[]).filter((id) => INTRO_PROMPTS[id].placeholder === "language")
      .map((id) => safeIntroText({ introPromptId: id, introLanguage: "zh" })),
    ...(Object.keys(TALK_PROMPTS) as TalkPromptId[]).map((id) => practice.promptSentence(id, "zh")),
    openerLine({ friend: "x", friendHandle: "h", opener: { askedBy: "x", introPromptId: "same_language", introLanguage: "zh" } } as never, "me" as never)!,
  ];
  const part = askPart("ready", ["zh"], { language: null, promptId: null });
  if (part.kind !== "ask") throw new Error("no ask panel");
  said.push(...part.languages.map((one) => one.label), ...part.sentences.map((one) => one.label));
  const named = said.filter((text) => text.includes("Chinese (Mandarin)"));
  expect(said.filter((text) => /\bzh\b|\{/.test(text))).toEqual([]);
  expect(named.length).toBeGreaterThanOrEqual(11);
  process.stdout.write(`SEEN ${JSON.stringify([...new Set(named)])}\n`);
});
