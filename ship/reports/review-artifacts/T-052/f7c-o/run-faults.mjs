// Faults one after the other: node data/f7c-o/run-faults.mjs [--older] r1 r2 ...   VOID: the changed module never ran.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const args = process.argv.slice(2);
const older = args[0] === "--older";
const read = (path) => existsSync(here(path)) ? readFileSync(here(path), "utf8") : "";
for (const id of older ? args.slice(1) : args) {
  const before = read("./marks.txt").length;
  const pauses = read("./pauses.txt").length;
  const at = new Date().toTimeString().slice(0, 8);
  const run = spawnSync("bash", [here("./check.sh"), "probe", ...(older ? FAULTS[id].older : FAULTS[id].tests)],
    { env: { ...process.env, FAULT: id }, encoding: "utf8", timeout: 300_000 });
  const out = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(here(`./fault-${id}${older ? "-older" : ""}.log`), out);
  const ran = read("./marks.txt").slice(before).includes(`${id} ran in`);
  const paused = read("./pauses.txt").slice(pauses).split("\n").length - 1;
  const git = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" }).stdout.trim() || "clean";
  const red = [...new Set([...out.matchAll(/FAIL\s+(\S+) > (.*)/g)].map((m) => `${m[1].split("/").at(-1)} > ${m[2].slice(0, 130)}`))];
  const why = [...new Set([...out.matchAll(/^(?:AssertionError|Error|TypeError): .*/gm)].map((m) => m[0].slice(0, 220)))];
  const totals = /Tests\s+(.*)/.exec(out)?.[1] ?? `no result, exit ${run.status}`;
  const line = `${at} ${id}${older ? " older" : ""}: ${!ran ? "VOID" : red.length ? "RED" : "GREEN"} git=${git} pauses=${paused} ${totals}\n`
    + [...red, ...why].map((r) => `    ${r}\n`).join("");
  appendFileSync(here("./faults-result.txt"), line);
  console.log(line);
}
