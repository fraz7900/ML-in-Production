// node data/dressfix2-o/repair.mjs : only the two cases of F-T-051-755, with the repair in memory, two runs at a time.
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const config = fileURLToPath(new URL("repair.config.mjs", import.meta.url));

async function run(FAULT) {
  const logfile = new URL(`repair-${FAULT}.log`, import.meta.url);
  const log = openSync(logfile, "w");
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn("npm", ["test", "-w", "@yaarian/backend", "--", "--maxWorkers=1", "--no-fsModuleCache", "--reporter=verbose",
        "--config", config, "--root", `${yaarian}services/backend`, "-t", "kept-alive connection usable|whose earlier request is answered",
        "src/upgrade.test.ts"],
      { cwd: yaarian, env: { ...process.env, FAULT, YAARIAN_TEST_DATABASE: "yaarian_dressfix2o_test" }, stdio: ["ignore", log, log] });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
  }
  const lines = readFileSync(logfile, "utf8").split("\n").filter((line) => /_loaded|^\s+Tests |^\s+[×✗✓]|AssertionError/.test(line));
  console.log(`== repair, ${FAULT}: exit ${code}\n${lines.join("\n")}`);
}

const queue = ["none", "short_keepalive", "left_timer"];
const worker = async () => { for (let next = queue.shift(); next; next = queue.shift()) await run(next); };
await Promise.all([worker(), worker()]);
