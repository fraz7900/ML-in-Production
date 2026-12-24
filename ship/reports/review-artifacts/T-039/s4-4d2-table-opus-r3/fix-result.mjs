// Corrects counts and line numbers in my own result file.
import { readFileSync, writeFileSync } from "node:fs";
const path = new URL("../s4-4d2-table-opus-r3.json", import.meta.url);
let text = readFileSync(path, "utf8");
const swap = (from, to) => { if (text.split(from).length !== 2) throw new Error(`not once: ${from}`); text = text.replace(from, () => to); };
swap("43 kinds of single faults, each at 60 random places, were counted as well. Of the 43 kinds, 40 break a rule by its letter and had a '!!' line every time, except two: the server had ended the call before the tap",
  "46 kinds of single faults, each at 60 random places, were counted as well. 42 kinds break a rule by its letter: 40 had a '!!' line every time, two never had one, both of them 'the server had ended the call before the tap'");
swap("Three more kinds break no rule by its letter; of those one is wholly invisible:", "(One more kind, 'a count fell once', was my mistake, the count did not fall there; made rightly it is marked, record Z.) Three kinds break no rule by its letter; of those one is wholly invisible:");
swap("Good runs: 1000 records with dumps of 0.25 to 1.5 s: with", "Good runs, 200 records for each of seven speeds of the dumps: with");
swap("36 deliberate faults in a copy, one at a time: 29 red, 7 green", "39 deliberate faults in a copy, one at a time: 32 red, 7 green");
const result = JSON.parse(text);
const lines = { "F-T-039-1883": 27, "F-T-039-1828": 8, "F-T-039-1841": 102 };
const fixed = { ...result, findings: result.findings.map((f) => (lines[f.id] ? { ...f, line: lines[f.id] } : f)) };
writeFileSync(path, `${JSON.stringify(fixed, null, 2)}\n`);
console.log(fixed.summary.slice(0, 1200));
