// Review only: node data/last5-O/harm.mjs <probe> <faults,comma>  runs one of my probes with each fault; "none" first gives the base.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [probe, list] = process.argv.slice(2);
let base = new Set();
for (const fault of ["none", ...list.split(",")]) {
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "app-last-q/jest5.config.js"), "--runInBand", "--forceExit", "--testTimeout=20000", "--verbose", `--testPathPatterns=app-last-q/q/${probe}[.]test`], { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: fault, NODE_OPTIONS: "--max-old-space-size=1500" }, maxBuffer: 1 << 28, timeout: 45_000 });
  const all = `${done.stdout}\n${done.stderr}`;
  appendFileSync(path.join(here, "log-harm.txt"), `\n===== ${probe} ${fault}\n${all}`);
  const red = [...all.matchAll(/^\s+✕ (.*)$/gm)].map((m) => m[1].replace(/ \(\d.*$/, ""));
  if (fault === "none") { base = new Set(red); console.log(`${probe}: base red ${red.length}, exit ${done.status}`); continue; }
  const extra = red.filter((one) => !base.has(one));
  const put = all.includes(`fault ${fault} put in`);
  console.log(`${fault} ${put ? "" : "NOT PUT IN "}${done.status === null ? "ENDLESS/KILLED " : ""}extra red ${extra.length}${extra.length ? `: ${extra.slice(0, 2).join(" | ").slice(0, 220)}` : ""}`);
}
