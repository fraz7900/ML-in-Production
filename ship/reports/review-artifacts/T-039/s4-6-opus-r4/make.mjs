// Copies the program at head and at f855b866 into this folder ("sim" copies take their sockets from fakenet.mts, so the
// whole program runs on a virtual clock), changed copies of the head, and the scripts of the first reviewer unchanged.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/";
const here = `${root}data/s4-6-opus-r4/`;
const before = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/s4-6-opus-r3/";
const file = "projects/yaarian/scripts/phone-test-delay.ts";
const show = (rev) => execFileSync("git", ["-C", root, "show", `${rev}:${file}`], { encoding: "utf8" });
const head = show("f49fdbd0");
if (head !== readFileSync(root + file, "utf8")) throw new Error("the working copy is not the head");
const change = (from, to) => {
  const text = head.replace(from, () => to);
  if (text === head) throw new Error(`not found: ${from}`);
  return text;
};
const sims = {
  head,
  old: show("f855b866"),
  "m-nowake": change("    turn.wake();\n", ""),
  "m-noset": change("if (now < shared.holdUntil) interrupted(now);", ""),
  "m-nodelay": change("link.freeAt = shared.holdUntil + shared.holdDelayMs;", "link.freeAt = shared.holdUntil;"),
};
mkdirSync(here, { recursive: true });
for (const [name, text] of Object.entries(sims)) {
  writeFileSync(`${here}sim-${name}.mts`, text.replace('from "node:net"', 'from "./fakenet.mts"'));
}
writeFileSync(`${here}real-head.mts`, head);
writeFileSync(`${here}real-old.mts`, sims.old);
for (const name of ["fakenet.mts", "random.mts", "cases.mts", "exact.mts", "real.mts"]) {
  writeFileSync(`${here}${name}`, readFileSync(before + name, "utf8"));
}
console.log("ok");
