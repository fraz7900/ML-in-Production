// node run.mjs <label> [fault ids...]; no ids = the clean head. SRV5O_BUSY=n: n busy processes, everything on core 0.
// SRV5O_OLD=1: the test file of the base. SRV5O_FILE / SRV5O_T: another file or case for a clean run.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { fileURLToPath } from "node:url";

import { faults } from "./faults.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const busyCount = Number(process.env.SRV5O_BUSY ?? 0);
const cores = process.env.SRV5O_CORES ?? (busyCount ? "0" : "0-15");

function run(label, id) {
  const fault = id ? faults[id] : { t: process.env.SRV5O_T ?? "" };
  const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv5o_test",
    ...(id ? { SRV5O_FAULT: id } : {}) };
  delete env.DATABASE_URL;
  delete env.REDIS_URL;
  const began = Date.now();
  const file = fault.file ?? process.env.SRV5O_FILE ?? "j5a-together";
  const res = spawnSync("taskset", ["-c", cores, process.execPath, "projects/yaarian/node_modules/vitest/vitest.mjs", "run",
    "--config", "data/srv5-o/vitest.config.mjs", "--no-fsModuleCache", "--reporter=verbose", `src/${file}.test.ts`,
    ...(fault.t ? ["-t", fault.t] : [])], { cwd: root, env, encoding: "utf8", timeout: 170_000, maxBuffer: 64 * 1024 * 1024 });
  const out = (res.stdout + res.stderr).replace(/\x1b\[[0-9;]*m/g, "");
  writeFileSync(`${root}data/srv5-o/logs/${label}-${id ?? file}.log`, out);
  const loaded = id ? ` loaded=${Object.keys(fault.edits).every((name) => out.includes(`SRV5O-FAULT ${id} loaded in ${name}`))}` : "";
  const lines = out.split("\n").filter((line) => /^\s*(?:✓|×|Tests |TIMING)|^\s*(?:\w*Error|Caused by):|Unhandled|^\s+[-+] +"/.test(line))
    .map((line) => line.trim().replace(/^([✓×]) .*?\.test\.ts > /, "$1 ").slice(0, 170));
  console.log(`## ${label} ${id ?? file}${loaded} exit=${res.status} ${((Date.now() - began) / 1000).toFixed(1)} s load=${loadavg()[0].toFixed(1)}\n`
    + [...new Set(lines)].slice(0, 26).map((line) => `  ${line}`).join("\n"));
}

const busy = Array.from({ length: busyCount }, () => spawn("taskset", ["-c", cores, process.execPath, "-e", "for(;;);"], { stdio: "ignore" }));
try {
  const [label, ...ids] = process.argv.slice(2);
  if (ids.length) for (const id of ids) run(label, id);
  else run(label);
} finally {
  for (const child of busy) child.kill("SIGKILL");
}
