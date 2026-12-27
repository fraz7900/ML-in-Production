// node data/srv5/clean/runs.mjs <count> [core]: the new case alone, count times, each in a fresh process.
// A setup file records the ratio that expect() saw and the time of the case.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { loadavg } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const [count, core] = process.argv.slice(2);
const vitest = [`${root}projects/yaarian/node_modules/vitest/vitest.mjs`, "run", "--config",
  `${root}data/srv5/clean/vitest.config.mjs`, "--reporter=verbose", "-t", "worst kinds"];
const results = [];
for (let run = 1; run <= Number(count); run += 1) {
  const command = core ? ["taskset", "-c", core, process.execPath, ...vitest] : [process.execPath, ...vitest];
  const { status, stdout, stderr } = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8" });
  const output = `${stdout}${stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
  const [, tenShort, long, ratio] = /PARTS (\d+) (\d+) RATIO ([\d.]+)/.exec(output) ?? [];
  const line = `run ${run}${core ? ` core ${core}` : ""}: exit=${status} ten-short=${tenShort} ms long=${long} ms ratio=${ratio} `
    + `case=${/worst kinds.*?(\d+)ms/.exec(output)?.[1]} ms load=${loadavg()[0].toFixed(1)}`;
  console.log(line);
  results.push(status);
  appendFileSync(`${root}data/srv5/clean/logs/runs.txt`, `${line}\n`);
}
console.log(`green ${results.filter((status) => status === 0).length} of ${results.length}`);
