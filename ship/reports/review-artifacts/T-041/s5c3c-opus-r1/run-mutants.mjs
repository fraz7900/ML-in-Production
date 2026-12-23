// REVIEW: each mutant against test files, one after the other. Usage: node run-mutants.mjs <file filters...> -- <mutant...>
import { spawnSync } from "node:child_process";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
const args = process.argv.slice(2);
const cut = args.indexOf("--");
const files = args.slice(0, cut);
for (const name of args.slice(cut + 1)) {
  const mutant = name === "none" ? "" : name;
  const run = spawnSync("npx", ["vitest", "run", "--config", "../../data/t041-s5c3c-opus-r1/vitest.config.mjs", "--maxWorkers=1", "--fsModuleCache=false", ...files], {
    cwd: `${root}/projects/yaarian`, env: { ...process.env, MUTANT: mutant, NO_COLOR: "1" }, encoding: "utf8", timeout: 170_000 });
  const text = `${run.stdout}\n${run.stderr}`;
  const red = [...text.matchAll(/^\s+×\s+(.*)$/gm)].map((match) => match[1].slice(0, 190));
  const said = [...text.matchAll(/^(?:END|250 HELD|APP) .*$|^250 HELD.*$/gm)].map((match) => match[0]);
  const total = text.match(/^\s+Tests .*$/m)?.[0].trim() ?? `no result: ${text.slice(-600)}`;
  process.stdout.write(`=== ${name} ${total}\n${red.map((line) => `    x ${line}\n`).join("")}${said.map((line) => `    ${line}\n`).join("")}`);
}
