// REVIEW: each mutant against the author's tests, one after the other. Usage: node run-mutants.mjs <file filters...> -- <mutant...>
import { spawnSync } from "node:child_process";
import { MUTANTS } from "./mutants.mjs";

const args = process.argv.slice(2);
const cut = args.indexOf("--");
const files = args.slice(0, cut);
const names = args.slice(cut + 1);
for (const name of names.length ? names : ["", ...Object.keys(MUTANTS)]) {
  const run = spawnSync("npx", ["vitest", "run", "--config", "../../data/t041-s5a-opus-r1/vitest.config.mjs", "--maxWorkers=1", ...files], {
    cwd: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian",
    env: { ...process.env, MUTANT: name, NO_COLOR: "1" }, encoding: "utf8", timeout: 170_000 });
  const text = `${run.stdout}\n${run.stderr}`;
  const red = [...text.matchAll(/^\s+×\s+(.*)$/gm)].map((match) => match[1].slice(0, 150));
  const total = text.match(/^\s+Tests .*$/m)?.[0].trim() ?? `no result: ${text.slice(-600)}`;
  process.stdout.write(`=== ${name || "(no mutant)"} ${total}\n${red.map((line) => `    x ${line}\n`).join("")}`);
}
