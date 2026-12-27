// node data/dressfix2-o/run.mjs : the whole of upgrade.test.ts for each entry, old and new file, at most two at a time.
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const config = fileURLToPath(new URL("faults.config.mjs", import.meta.url));
const root = `${yaarian}services/backend`;

async function run({ name, env }) {
  const logfile = new URL(`${name}.log`, import.meta.url);
  const log = openSync(logfile, "w");
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn("npm", ["test", "-w", "@yaarian/backend", "--", "--maxWorkers=1", "--no-fsModuleCache", "--reporter=verbose",
        "--config", config, "--root", root, "src/upgrade.test.ts"],
      { cwd: yaarian, env: { ...process.env, ...env, YAARIAN_TEST_DATABASE: "yaarian_dressfix2o_test" }, stdio: ["ignore", log, log] });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
  }
  const text = readFileSync(logfile, "utf8");
  const ran = (text.match(/fault_ran=/g) ?? []).length;
  const lines = text.split("\n").filter((line) => /fault_loaded=|file_loaded=|^\s+Tests |^\s+[×✗]/.test(line));
  console.log(`== ${name}: exit ${code}, fault_ran ${ran}\n${lines.join("\n")}`);
}

const queue = [
  { name: "none-new", env: {} },
  ...["short_keepalive", "left_timer", "slow_refusal", "no_cut_behind"].flatMap((FAULT) =>
    ["old", "new"].map((FILE) => ({ name: `${FAULT}-${FILE}`, env: { FAULT, FILE } }))),
  { name: "stall-old", env: { FILE: "old", STALL: "1" } },
  { name: "stall-new", env: { FILE: "new", STALL: "1" } },
];
const worker = async () => { for (let next = queue.shift(); next; next = queue.shift()) await run(next); };
await Promise.all([worker(), worker()]);
