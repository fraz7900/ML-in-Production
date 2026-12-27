// Usage: node run.mjs <label> [fault ids...]; no ids = the clean file. SRV4C_BUSY=n starts n busy processes and pins all to core 0.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const here = `${root}data/srv4c-o/`;
mkdirSync(`${here}logs`, { recursive: true });
mkdirSync(`${here}tmp`, { recursive: true });
const busyCount = Number(process.env.SRV4C_BUSY ?? 0);
const pin = busyCount ? ["-c", "0"] : ["-c", "0-15"];

function run(label, fault) {
  const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv4bo_test",
    TMPDIR: `${here}tmp`, ...(fault ? { SRV4C_FAULT: fault } : {}) };
  delete env.DATABASE_URL;
  delete env.REDIS_URL;
  const began = Date.now();
  const res = spawnSync("taskset", [...pin, process.execPath, "projects/yaarian/node_modules/vitest/vitest.mjs", "run", "--config",
    "data/srv4c-o/vitest.config.mjs", "--no-fsModuleCache", "--reporter=verbose", ...(process.env.SRV4C_T ? ["-t", process.env.SRV4C_T] : [])],
  { cwd: root, env, encoding: "utf8", timeout: 200_000, maxBuffer: 64 * 1024 * 1024 });
  const out = res.stdout + res.stderr;
  writeFileSync(`${here}logs/${label}${fault ? `-${fault}` : ""}.log`, out);
  const loaded = fault ? ` loaded=${out.includes(`SRV4C-FAULT ${fault} loaded`)}` : "";
  const lines = out.split("\n").filter((line) => /^\s*(?:✓|×|→|Tests )|^PROBE|^\s*(?:\w*Error|Caused by):|Unhandled/.test(line));
  console.log(`## ${label} ${fault ?? "clean"}${loaded} exit=${res.status} ${Date.now() - began} ms`);
  console.log(lines.slice(0, 24).map((line) => `  ${line.trim().slice(0, 170)}`).join("\n"));
}

const busy = Array.from({ length: busyCount }, () => spawn("taskset", ["-c", "0", process.execPath, "-e", "for(;;);"], { stdio: "ignore" }));
try {
  const [label, ...faults] = process.argv.slice(2);
  if (faults.length) for (const fault of faults) run(label, fault);
  else run(label);
} finally {
  for (const child of busy) child.kill("SIGKILL");
}
