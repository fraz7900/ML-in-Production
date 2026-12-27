// Every line of the three old files must stand in the new story file (as a multiset, whitespace trimmed); prints what differs both ways.
import { execFileSync } from "node:child_process";

const dir = "projects/yaarian/services/backend/src/safety/erase/";
const show = (rev, file) => execFileSync("git", ["show", `${rev}:${dir}${file}`], { encoding: "utf8" });
const old = ["f7-story.test.ts", "test-f7-story.ts", "f7-pairs.test.ts"].map((file) => show("ebaf8a83", file));
const now = show("d745d88b", "f7-story.test.ts");
const count = (text) => {
  const lines = new Map();
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) lines.set(line, (lines.get(line) ?? 0) + 1);
  return lines;
};
const a = count(old.join("\n"));
const b = count(now);
for (const [line, n] of a) if ((b.get(line) ?? 0) < n) console.log(`- (${n}->${b.get(line) ?? 0}) ${line}`);
for (const [line, n] of b) if ((a.get(line) ?? 0) < n) console.log(`+ (${a.get(line) ?? 0}->${n}) ${line}`);
const tally = (text) => [text.match(/^it\./gm)?.length ?? 0, text.match(/expect\(/g)?.length ?? 0];
console.log("it blocks and expects, old:", old.map(tally), "new:", tally(now));
// The bodies as whole blocks, so that a change of order would show too.
const body = (text, from, to) => { const i = text.indexOf(from); const j = text.indexOf(to, i); return i < 0 || j < 0 ? null : text.slice(i, j); };
for (const [name, source, from, to] of [
  ["startStory", old[1], "function startStory", "return { ...suite"],
  ["case 8 a", old[2], 'it.skipIf(skipDbTests)("F7 case 8: no pair', "}, 30_000);"],
  ["case 8 b", old[2], 'it.skipIf(skipDbTests)("F7 case 8: blocking', "\n});"],
]) {
  const was = body(source, from, to);
  console.log(name, was === null ? "NOT FOUND" : was === body(now, from, to) ? "identical" : "DIFFERENT", was?.length);
}
