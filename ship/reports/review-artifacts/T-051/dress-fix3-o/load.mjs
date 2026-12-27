// node data/dressfix3-o/load.mjs HOGS : the old and the new file at once, each alone on one core beside HOGS busy
// processes of its own. The busy processes are children of this script and end with it, or after 100 s.
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const hogs = Number(process.argv[2]);

async function run(FILE, core) {
  const busy = Array.from({ length: hogs }, () =>
    spawn("taskset", ["-c", core, process.execPath, "-e", "const end = Date.now() + 100000; while (Date.now() < end);"], { stdio: "ignore" }));
  const logfile = `${here}logs/load-${hogs}-${FILE}.log`;
  const log = openSync(logfile, "w");
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn("taskset", ["-c", core, `${yaarian}node_modules/.bin/vitest`, "run", "--root", `${yaarian}services/backend`,
        "--maxWorkers=1", "--no-fsModuleCache", "--reporter=verbose", "--config", `${here}load.config.mjs`, "src/upgrade.test.ts",
        "-t", "no answer at all"],
      { cwd: yaarian, stdio: ["ignore", log, log], env: { ...process.env, FILE, NO_COLOR: "1", DEPLOY_ENV: "test",
        YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_dressfix3o_test", TMPDIR: `${here}tmp` } });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
    for (const one of busy) one.kill();
  }
  const text = readFileSync(logfile, "utf8");
  const after = [...text.matchAll(/^after=(-?\d+)/gm)].map((match) => match[1]);
  console.log(`== hogs ${hogs} ${FILE}: exit ${code}; after = ${after.join(" ")}\n${(text.match(/^\s+Tests .*$/m) ?? ["no count"])[0]}`);
}
await Promise.all([run("old", "9"), run("new", "11")]);
