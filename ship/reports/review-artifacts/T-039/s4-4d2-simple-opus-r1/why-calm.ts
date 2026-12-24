/** The calm worlds with a wrong time: how late was the least late line of that app start? (Before that: is there any other cause?) */
import { play } from "./worlds.js";

let [wrong, allLate, other] = [0, 0, 0];
for (let seed = 1; seed <= 30_000; seed++) {
  const w = play(seed);
  for (const bad of w.wrong) {
    wrong += 1;
    const i = w.truths.indexOf(bad.truth);
    // The lines of the same start of the app, as lineSpans tells them apart.
    let from = i;
    while (from > 0 && w.lines[from]!.line.n !== 1 && w.lines[from]!.line.t >= w.lines[from - 1]!.line.t) from -= 1;
    let to = i + 1;
    while (to < w.lines.length && w.lines[to]!.line.n !== 1 && w.lines[to]!.line.t >= w.lines[to - 1]!.line.t) to += 1;
    const least = Math.min(...w.late.slice(from, to));
    if (least >= bad.miss) allLate += 1;
    else { other += 1; console.log("another cause", { seed, ...bad, least, lines: to - from }); }
  }
}
console.log({ wrong, allLate, other });
