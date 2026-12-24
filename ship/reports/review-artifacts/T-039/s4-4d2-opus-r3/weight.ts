/** Of every wrong span outside the named cases: does it lie after `untrustedFrom`, and is its error more than the line's delay? */
import { clockJumps } from "../../projects/yaarian/scripts/phone-record-time.js";
import { makeWorld, play } from "./worlds.js";

let wrongLines = 0; let trusted = 0; let beyondDelay = 0; let noCable = 0; let noCableWorst = 0;
for (let k = 1; k <= 150_000; k++) {
  const world = makeWorld(k);
  const { wrong, samples } = play(world);
  for (const w of wrong) {
    if (w.kind.includes("(named)")) continue;
    wrongLines += 1;
    const from = clockJumps(samples)[0]?.from ?? Infinity;
    if (w.at.from < from) { trusted += 1; console.log(k, w.kind, "miss", Math.round(w.miss), "delay", Math.round(w.arrived - w.truth), "at", Math.round(w.at.from), Math.round(w.at.to), "untrustedFrom", Math.round(from), JSON.stringify(world.sets.map((s) => [Math.round(s.at), Math.round(s.by)])), "out", JSON.stringify(world.out?.map(Math.round))); }
    if (w.miss > w.arrived - w.truth) beyondDelay += 1;
    if (w.arrived - w.truth < 100) { noCable += 1; noCableWorst = Math.max(noCableWorst, w.miss); }
  }
}
console.log({ wrongLines, inTheTrustedStretch: trusted, errorLargerThanTheDelayOfTheLine: beyondDelay, arrivedAtOnce: noCable, arrivedAtOnceWorstMs: Math.round(noCableWorst) });
