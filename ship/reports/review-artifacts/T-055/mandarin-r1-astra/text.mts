import assert from "node:assert/strict";
import * as old from "./base-displayNames.ts";
import * as oldPractice from "./base-practiceTexts.ts";
import * as previous from "./base-catalog.ts";
import { TALK_PROMPTS, INTRO_PROMPTS } from "../../projects/yaarian/packages/shared/dist/index.js";
import { LANGUAGES, INTERESTS } from "../../projects/yaarian/services/backend/src/catalog.ts";
import * as names from "../../projects/yaarian/apps/mobile/src/viewmodel/displayNames.ts";
import * as practice from "../../projects/yaarian/apps/mobile/src/viewmodel/practiceTexts.ts";
import { introChoices } from "../../projects/yaarian/apps/mobile/src/viewmodel/discovery.ts";
import { toggleDraftLanguage } from "../../projects/yaarian/apps/mobile/src/viewmodel/profileSetup.ts";
assert.deepEqual(LANGUAGES,[...previous.LANGUAGES,"zh"]);
assert.deepEqual(INTERESTS,previous.INTERESTS);
for(const slug of INTERESTS) {
  assert.equal(names.interestName(slug),old.interestName(slug));
  assert.equal(names.interestInSentence(slug),old.interestInSentence(slug));
}
const catalog = {languages:LANGUAGES,interests:INTERESTS};
const draft = toggleDraftLanguage({languages:[],interests:[]},"zh",catalog);
assert.deepEqual(draft.languages,["zh"]);
let longestIntro = 0, longestPractice = 0;
for (const code of LANGUAGES) {
  const expected = code === "zh" ? "Chinese (Mandarin)" : old.languageName(code);
  assert.equal(names.languageName(code),expected);
  assert.equal(practice.languageName(code),expected);
  for (const id of Object.keys(TALK_PROMPTS)) {
    const sentence = practice.promptSentence(id,code);
    assert.equal(sentence,code === "zh" ? TALK_PROMPTS[id].replace("{language}",expected) : oldPractice.promptSentence(id,code));
    longestPractice = Math.max(longestPractice,sentence.length);
  }
  const own = {languages:[code],interests:INTERESTS};
  for (const {selection,label} of introChoices(own)) {
    const expectedLabel = INTRO_PROMPTS[selection.introPromptId].text.replace("{language}",expected).replace("{interest}",old.interestInSentence(selection.introInterest ?? ""));
    assert.equal(label,expectedLabel);
    if (selection.introLanguage) longestIntro = Math.max(longestIntro,label.length);
  }
  for (const first of INTERESTS) for (const second of INTERESTS) {
    const other = { languages:[code], interests:[first,second] };
    const line = names.commonLines(own,other);
    if(code !== "zh") assert.deepEqual(line,old.commonLines(own,other));
    else assert(line[0].endsWith("speak Chinese (Mandarin)"));
  }
}
console.log("All nine languages and eight interests passed", {longestIntro,longestPractice});
