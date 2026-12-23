// Copies the program (head and the version before the last pass) into this folder. The only change in the
// "sim" copies is the module from which sockets come, so that the whole program runs on a virtual clock.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/";
const here = `${root}data/s4-6-opus-r3/`;
const file = "projects/yaarian/scripts/phone-test-delay.ts";
const head = readFileSync(root + file, "utf8");
const old = execFileSync("git", ["-C", root, "show", `45ba7e6d:${file}`], { encoding: "utf8" });
for (const [name, text] of Object.entries({ head, old })) {
  const sim = text.replace('from "node:net"', 'from "./fakenet.mts"');
  if (sim === text) throw new Error("import not found");
  writeFileSync(`${here}real-${name}.mts`, text);
  writeFileSync(`${here}sim-${name}.mts`, sim);
}
console.log("ok");
