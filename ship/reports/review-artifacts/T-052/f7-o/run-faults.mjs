// Runs planted faults one after the other. Usage through check.sh: fault o1 o2 | fault --all o1 (the whole erase folder)
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const args = process.argv.slice(2);
const mode = args[0]?.startsWith("--") ? args.shift() : "--f7";
const marks = () => existsSync(here("./marks.txt")) ? readFileSync(here("./marks.txt"), "utf8") : "";
for (const id of args) {
  const before = marks().length;
  const files = mode === "--all" ? FAULTS[id].all : mode === "--story" ? ["f7-story"] : mode === "--clock" ? ["f7-clock"] : mode === "--probe" ? ["story.probe.ts", "-t", "P[45]"] : FAULTS[id].tests;
  const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--config", here("./vitest.config.mjs"), ...files],
    { env: { ...process.env, FAULT: id }, encoding: "utf8", timeout: 400_000 });
  const out = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(here(`./fault-${id}${mode}.log`), out);
  const ran = marks().slice(before).includes(`${id} ran in`);
  const git = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" }).stdout.trim() || "clean";
  const red = [...new Set([...out.matchAll(/FAIL\s+(\S+) > (.*)/g)].map((m) => `${m[1].split("/").at(-1)} > ${m[2].slice(0, 150)}`))];
  const totals = /Tests\s+(.*)/.exec(out)?.[1] ?? `no result, exit ${run.status}`;
  const line = `${id} ${mode}: ${!ran ? "VOID" : red.length ? "RED" : "GREEN"} ran=${ran} git=${git} ${totals}\n${red.map((r) => `    ${r}\n`).join("")}`;
  appendFileSync(here("./faults-result.txt"), line);
  console.log(line);
}
