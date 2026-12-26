// Review only, round 2: node data/t055-opus-r2/repair.mjs. A repair of the number rule, tried beside the real one.
// (1) between digits any signs that are neither letter nor digit; (2) ringed black digits and the Chinese zero are digits;
// (3) honest pieces are taken out of the run first, and what is left is counted (so "2010-2015, 2 kids" is honest).
import { bioProblem, tidyBio } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/packages/shared/dist/index.js";

const DIGIT = /^\p{Nd}$/u;
const plainDigit = (letter) => {
  const code = letter.codePointAt(0);
  let value = 0;
  while (value < 9 && DIGIT.test(String.fromCodePoint(code - value - 1))) value += 1;
  return String(value);
};
const asRead = (text) =>
  text
    .replace(/[\u2776-\u277e]/gu, (one) => String(one.codePointAt(0) - 0x2775))
    .replace(/\u3007/gu, "0")
    .normalize("NFKD")
    .replace(/[\p{M}\u200c\u200d]/gu, "")
    .replace(/\p{Nd}/gu, plainDigit);
const RUN = /\d(?:[^\p{L}\p{N}]*\d){6,}/gu;
const YEAR = "(?:19|20)\\d\\d";
const PIECES = [
  "(?<!\\d)[0-2]?\\d[.:][0-5]\\d\\s?[\\-\\u2013]\\s?[0-2]?\\d[.:][0-5]\\d(?!\\d)",
  `(?<!\\d)\\d{1,2}([./\\-])\\d{1,2}\\1${YEAR}(?!\\d)`,
  `(?<!\\d)${YEAR}-\\d\\d-\\d\\d(?!\\d)`,
  `(?<!\\d)${YEAR}(?:\\s?[/\\-\\u2013,]\\s?${YEAR})*(?!\\d)`,
  "(?<!\\d)\\d{1,3}(?:[\\s,.]000)+(?!\\d)",
].map((one) => new RegExp(one, "gu"));
const repaired = (raw) =>
  (asRead(tidyBio(raw)).match(RUN) ?? []).some((run) => {
    const left = PIECES.reduce((text, piece) => text.replace(piece, " "), run);
    return (left.match(/\d/gu) ?? []).length >= 7;
  });

const holes = [
  ...["*", "|", "=", "~", "•", "#", "&", ";", "\\", "،", "؛", "٫", "٬", "।", "、", "→", "×", "[", "]", "!", "📞", "❤️"].map((sign) => ["0300", "123", "4567"].join(sign)),
  "۰۳۰۰،۱۲۳،۴۵۶۷", "0*3*0*0*1*2*3*4*5*6*7", "❶❷❸❹❺❻❼", "0300 | 123 | 4567", "0300, 123, 4567", "0300 1234567", "+92 300 1234567", "0300 1987 4567",
];
const honest = [
  "Teacher 2010-2015, 2 kids", "In Dubai 2010-2015. 3 kids", "Born 12.05.1990, 3 kids", "5 ft 11, 1988, 2 cats", "Free 9:00-12:00, 18:00-22:00",
  "Free 18:00-22:00, 7 days", "Since 1857, 1947", "1,000,000 steps", "2010-2015", "World Cup 1992, 2009", "Kids 12, 10, 8", "24/7 tea", "I am 25 📚 2 cats 🐈 3 kids", "10 * 10 = 100", "$2.50 for tea, 3 cups",
];
const line = (raw) => console.log(`today ${String(bioProblem(tidyBio(raw)) ?? "TAKEN").padEnd(10)} repaired ${repaired(raw) ? "refused" : "TAKEN  "}  ${JSON.stringify(raw)}`);
console.log("## numbers: 'today TAKEN' is the fault");
holes.forEach(line);
console.log("\n## honest: 'today contact' is a false alarm");
honest.forEach(line);
let worst = 0;
for (const part of ["1 ", "1", "2010-", "1.", "\ufdfa", "12:00-", "1,000"]) {
  const text = part.repeat(320).slice(0, 320);
  const from = performance.now();
  repaired(text);
  worst = Math.max(worst, performance.now() - from);
}
console.log(`\nworst time of the repaired number rule: ${worst.toFixed(2)} ms`);
