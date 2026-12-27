// P2: groups the seven ends by L's answer, for each question and hour.
import { readFileSync } from "node:fs";

const seen = new Map();
for (const line of readFileSync(new URL("./probe-out.txt", import.meta.url), "utf8").split("\n")) {
  if (!line.startsWith("P2JSON ")) continue;
  const [key, reason, answer] = JSON.parse(line.slice(7));
  if (!seen.has(key)) seen.set(key, new Map());
  seen.get(key).set(reason, answer);
}
for (const [key, answers] of seen) {
  const kinds = new Map();
  for (const [reason, answer] of answers) kinds.set(answer, [...(kinds.get(answer) ?? []), reason]);
  if (kinds.size === 1) console.log(`${key}: all ${answers.size} alike: ${[...kinds.keys()][0].slice(0, 170)}`);
  else console.log(`${key}: DIFFERENT\n${[...kinds].map(([a, r]) => `    [${r.join(", ")}] ${a.slice(0, 260)}`).join("\n")}`);
}
