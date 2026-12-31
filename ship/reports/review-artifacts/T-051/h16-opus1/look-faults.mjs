// Reviewer O: one planted fault at a time in a COPY of look.sh, with a copy of look.test.ts beside it (the test finds the
// script by its own place). No source file is changed. Run from projects/yaarian: node <this file>.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const yaarian = `${root}/projects/yaarian`;
const look = readFileSync(`${yaarian}/infra/server/look.sh`, "utf8");
const test = readFileSync(`${yaarian}/scripts/look.test.ts`, "utf8");

const FAULTS = [
  ["none", "", ""],
  ["port word only as JSON, not as the bare word", "/^(startup_failed|port_in_use)$/", "/^startup_failed$/"],
  ["port word only bare, not as JSON", '"error":"(startup_failed|port_in_use|', '"error":"(startup_failed|'],
  ["the clock's word looked for in every line", "[[ ${lines%%$'\\n'*} == *", "[[ $lines == *"],
  ["the clock's word without its end", '*" waiting_for_clock=false "*', '*" waiting_for_clock=false"*'],
  ["only `true` is refused, a missing word is good", '== *" waiting_for_clock=false "*', '!= *" waiting_for_clock=true "*'],
  ["the last line is no longer asked", '[ "${lines##*$\'\\n\'}" = "result=ok" ] &&', "true &&"],
];

const run = async ([name, from, to], index) => {
  if (from && look.split(from).length !== 2) return `${name}: NOT PLANTED`;
  const dir = path.join(root, "data/h16-review/plant", String(index));
  mkdirSync(path.join(dir, "scripts"), { recursive: true });
  mkdirSync(path.join(dir, "infra/server"), { recursive: true });
  writeFileSync(path.join(dir, "infra/server/look.sh"), from ? look.replace(from, () => to) : look);
  writeFileSync(path.join(dir, "scripts/look.test.ts"), test);
  const child = spawn(process.execPath, ["--import", "tsx", "--test-name-pattern", "each thing not well|what still counts",
    path.join(dir, "scripts/look.test.ts")], { cwd: yaarian });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  const code = await new Promise((resolve) => { child.once("close", resolve); });
  // The rows that failed, by name: the test names each as the start of its JSON.
  const red = [...new Set([...out.matchAll(/\[\\?"([^"\\]+)\\?",\{/g)].map((found) => found[1]))];
  const ran = /# pass (\d+)|ℹ pass (\d+)/.exec(out);
  return `${name}: exit ${code}, passed ${ran?.[1] ?? ran?.[2]}, red rows: ${red.join(" | ") || "none"}`;
};

// Two at a time, so that the computer is not crowded.
const waiting = FAULTS.map((fault, index) => [fault, index]);
const worker = async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) console.log(await run(...next));
};
await Promise.all([worker(), worker()]);
