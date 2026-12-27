// node run.mjs <label> - [vitest args]         plain run
// node run.mjs <label> <faults.json> [ids...]  one fault at a time: planted, proven loaded, restored in a finally
// BUSY=<n> adds n busy processes of this script's own for the length of the run (at most 8).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
const yaarian = `${root}projects/yaarian/`;
const src = `${yaarian}services/backend/src/`;
mkdirSync(`${here}tmp`, { recursive: true });
mkdirSync(`${here}logs`, { recursive: true });
const busyCount = Math.min(8, Number(process.env.BUSY ?? 0));

function vitest(name, args) {
  const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv4bo_test", TMPDIR: `${here}tmp` };
  delete env.DATABASE_URL;
  delete env.REDIS_URL;
  const prefix = process.env.CORES ? ["taskset", "-c", process.env.CORES] : [];
  const command = [...prefix, process.execPath, "node_modules/vitest/vitest.mjs", "run", "--root", "services/backend",
    "--maxWorkers=1", "--no-file-parallelism", "--no-fsModuleCache", "--reporter=verbose", ...args];
  const busy = Array.from({ length: busyCount }, () => spawn(prefix[0] ?? process.execPath,
    [...prefix.slice(1), ...(prefix.length ? [process.execPath] : []), "-e", "for(;;);"], { stdio: "ignore" }));
  const began = Date.now();
  try {
    const run = spawnSync(command[0], command.slice(1), { cwd: yaarian, env, encoding: "utf8", timeout: 280_000 });
    const out = run.stdout + run.stderr;
    writeFileSync(`${here}logs/${name}.log`, out);
    const lines = out.split("\n").filter((line) => /^\s*(?:✓|×|Tests )|AssertionError|Error:/.test(line));
    return { out, status: run.status, ms: Date.now() - began,
      text: lines.slice(0, 24).map((line) => `  ${line.trim().slice(0, 190)}`).join("\n") };
  } finally {
    for (const child of busy) child.kill("SIGKILL");
  }
}

const [label, list, ...wanted] = process.argv.slice(2);
if (list === "-") {
  const run = vitest(label, wanted);
  console.log(`${label} exit=${run.status} ${run.ms} ms\n${run.text}`);
} else {
  const faults = JSON.parse(readFileSync(`${here}${list}`, "utf8"));
  for (const [id, { file, tests, edits }] of Object.entries(faults)) {
    if (wanted.length && !wanted.includes(id)) continue;
    const path = src + file;
    const original = readFileSync(path, "utf8");
    try {
      let text = original;
      for (const [from, to] of edits) {
        if (text.split(from).length !== 2) throw new Error(`${id}: place not found once: ${from}`);
        text = text.replace(from, () => to);
      }
      const mark = `SRV4BO-FAULT-${id} loaded`;
      writeFileSync(path, `${text}\nprocess.stdout.write(${JSON.stringify(`${mark}\n`)});\n`);
      const run = vitest(`${label}-${id}`, tests);
      console.log(`${label} ${id} loaded=${run.out.includes(mark)} exit=${run.status} ${run.status === 0 ? "GREEN" : "RED"} ${run.ms} ms\n${run.text}`);
    } finally {
      writeFileSync(path, original);
    }
  }
}
console.log(`tracked changes now: ${spawnSync("git", ["diff", "--stat"], { cwd: root, encoding: "utf8" }).stdout || "none"}`);
