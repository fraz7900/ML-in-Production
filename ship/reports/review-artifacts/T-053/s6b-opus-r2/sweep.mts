// Part PART of 8 of all code points: the columns the function gives, and what vanishes without a word.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MARK, NO_TEXT, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const PARTS = 8;
const part = Number(process.argv[2]);
const counted: Record<string, number> = {};
const alone: string[] = [];
let shown = 0;
let unmarked = 0;
// "a" + sign, 24 times, in a room of 22: 22 pairs on the first line = none, 11 = one, 7 = two.
for (let cp = part; cp <= 0x10ffff; cp += PARTS) {
  const sign = String.fromCodePoint(cp);
  if (framed(sign, 40)[0] === NO_TEXT && !/\p{Cc}/u.test(sign)) alone.push(cp.toString(16));
  if (cp < 0xa0) continue;
  const pair = "a" + sign;
  const lines = framed(pair.repeat(24), 24);
  if (lines.some((l) => !l.startsWith(MARK))) unmarked += 1;
  const first = lines[0]!.slice(MARK.length);
  if (!first.startsWith(pair)) { shown += 1; continue; }
  counted[cp] = Math.round(22 / (first.split("a").length - 1)) - 1;
}
console.log(`part ${part}: kept ${Object.keys(counted).length}, shown ${shown}, unmarked ${unmarked}, alone: ${alone.join(" ")}`);
writeFileSync(fileURLToPath(new URL(`./counted-${part}.json`, import.meta.url)), JSON.stringify(counted));
