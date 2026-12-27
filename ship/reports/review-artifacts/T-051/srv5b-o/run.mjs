// node run.mjs <label> [--file f] [--t pattern] [--busy n] [--mem] [--times n] [--old] [--node "flags"] [--timeout ms] [fault ids]
// Never more than cores 0 to 3. With --busy, the test and its busy neighbours share core 3 alone.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { faults } from "./faults.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const scratch = `${root}data/srv5b-p/`;
const { values: o, positionals: [label, ...ids] } = parseArgs({ allowPositionals: true, options: {
  file: { type: "string", default: "staff/clean-text" }, t: { type: "string", default: "" },
  busy: { type: "string", default: "0" }, mem: { type: "boolean", default: false }, times: { type: "string", default: "1" },
  old: { type: "boolean", default: false }, node: { type: "string", default: "" }, timeout: { type: "string", default: "15000" },
} });
const times = Number(o.times);
const cores = Number(o.busy) ? process.env.SRV5BP_CORE ?? "3" : times > 1 ? "0-2" : "0-3";
const spin = "for(;;);";
const memory = "const a=new Float64Array(8e6);let k;for(;;){for(let i=0;i<a.length;i+=8)a[i]+=1;k=Array.from({length:2e5},(_,i)=>({i}));}";

function run(id, n) {
  const fault = id ? faults[id] : undefined;
  const pattern = o.t || fault?.t;
  const { DATABASE_URL, REDIS_URL, ...inherited } = process.env;
  const env = { ...inherited, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv5bp_test",
    SRV5BP_PRINT: "1", SRV5BP_TIMEOUT: o.timeout, ...(id ? { SRV5BP_FAULT: id } : {}), ...(o.old ? { SRV5BP_OLD: "1" } : {}),
    ...(o.node ? { NODE_OPTIONS: o.node } : {}) };
  const loadBefore = loadavg()[0].toFixed(1);
  const res = spawnSync("taskset", ["-c", cores, process.execPath, "projects/yaarian/node_modules/vitest/vitest.mjs", "run",
    "--config", "data/srv5b-p/vitest.config.mjs", "--reporter=verbose", `src/${fault?.file ?? o.file}.test.ts`,
    ...(pattern ? ["-t", pattern] : [])],
  { cwd: root, env, encoding: "utf8", timeout: 200_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 });
  const out = (res.stdout + res.stderr).replace(/\x1b\[[0-9;]*m/g, "");
  const name = [label, id, o.old && "old", times > 1 && n].filter(Boolean).join("-");
  writeFileSync(`${scratch}${name}.log`, out);
  const loaded = fault ? ` loaded=${Object.keys(fault.edits).every((f) => out.includes(`SRV5BP-FAULT ${id} loaded in ${f}`))}` : "";
  const head = `${name}${loaded} exit=${res.status} load=${loadBefore} ${out.match(/SRV5BP (?:ratio|old) .*/)?.[0] ?? ""}`;
  const lines = times > 1 ? [] : [...new Set(out.split("\n")
    .filter((line) => /^\s*(?:✓|×|Tests )|^\s*\w*Error: |Unhandled|SRV5BP observed/.test(line))
    .map((line) => line.trim().slice(0, 260)))];
  const text = [head, ...lines.map((line) => `    ${line}`)].join("\n");
  console.log(text);
  appendFileSync(`${scratch}summary.txt`, `${text}\n`);
}

const busy = Array.from({ length: Number(o.busy) }, () =>
  spawn("taskset", ["-c", cores, process.execPath, "-e", o.mem ? memory : spin], { stdio: "ignore" }));
try {
  for (const id of ids.length ? ids : [undefined]) for (let n = 1; n <= times; n += 1) run(id, n);
} finally {
  for (const child of busy) child.kill("SIGKILL");
}
