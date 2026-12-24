/** My records judged by the project's rule 7 and by the proposed one (in the copy m/), 20 seeds each. */
import { evidenceOf as nowEvidence } from "../../projects/yaarian/scripts/phone-show.js";
import { phoneVerdict as now } from "../../projects/yaarian/scripts/phone-verdict.js";
import { phoneVerdict as then } from "./m/scripts/phone-verdict.js";
import { dumpsIn, type Line } from "../../projects/yaarian/scripts/phone-world.js";
import { phase, recordOf, run } from "./records.js";
import { mine } from "./mine.js";

const lateRing = (mic: boolean) => (seed: number) => recordOf(run(seed, (r) => {
  for (const [i, p] of r.phones.entries()) {
    p.lines = p.lines.map((l) => (l.c === 2 ? { ...l, c: 3 } : l)) as Line[];
    p.lines.push(phase(362_000, i ? "ringing" : "calling", 2), phase(365_000, "ended", 2, "missed"));
    p.calls = { main: 1, block: 3 };
  }
  if (mic) dumpsIn(r.phones[1], 365_500, 371_500, { recording: "yes" });
}));
const all: Array<[string, (seed: number) => string]> = [
  ...Object.entries(mine).map(([name, [, make]]) => [name, make] as [string, (seed: number) => string]),
  ["n-good-unanswered-ring-17s-after-End", lateRing(false)],
  ["o-mic-on-after-an-unanswered-ring-17s-after-End", lateRing(true)],
];
const tally = (judge: typeof now, make: (seed: number) => string) => {
  const found: Record<string, number> = {};
  for (let seed = 1; seed <= 20; seed++) {
    const verdict = judge(nowEvidence(JSON.parse(make(seed)))).rules[7]!.verdict;
    found[verdict] = (found[verdict] ?? 0) + 1;
  }
  return Object.entries(found).map(([v, n]) => `${v} x${n}`).join(", ");
};
for (const [name, make] of all) console.log(`${name}: rule 7 now ${tally(now, make)}; proposed ${tally(then, make)}`);
