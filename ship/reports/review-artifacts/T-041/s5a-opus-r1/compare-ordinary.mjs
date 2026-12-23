// REVIEW: compares the two recordings, without the ring event that belongs to the set-up of a call.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const read = (name) => JSON.parse(readFileSync(`${import.meta.dirname}/ordinary-${name}.json`, "utf8"));
const [before, after] = [read("old"), read("new")];
const clean = (entry) => ({ ...entry, log: entry.log.filter(({ what }) => what.type !== "call.ringing") });
let different = 0;
for (const title of new Set([...Object.keys(before), ...Object.keys(after)])) {
  if (!isDeepStrictEqual(clean(before[title]), clean(after[title]))) {
    different += 1;
    console.log("DIFFERENT", title, JSON.stringify(clean(before[title]).log), JSON.stringify(clean(after[title]).log));
  }
}
console.log(`${Object.keys(after).length} endings compared, ${different} different`);
