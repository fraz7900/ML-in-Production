// touched: the touched tests as the brief names them. busy: the changed timing tests on ONE processor shared with three endless loops.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const env = { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_j3ho_test", TMPDIR: `${HERE}tmp`, J3HO_NAME: process.argv[2] };
const report = (name, run, started) => {
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`${HERE}logs/${name}.log`, out);
  console.log(name, "exit", run.status, `${Math.round((performance.now() - started) / 1000)}s`,
    out.split("\n").filter((l) => /Test Files|^\s+Tests|S0 scan|AssertionError|✗|×/.test(l)).join(" | "));
};
const started = performance.now();
if (process.argv[2] === "touched") {
  report("touched", spawnSync("npm", ["test", "--", "src/lock-sites", "src/index-shutdown", "src/stop-shutdown", "src/upgrade.test.ts", "src/auth/small-clean",
    "--maxWorkers=1"], { env, encoding: "utf8", timeout: 400_000 }), started);
} else {
  const hogs = [1, 2, 3].map(() => spawn("taskset", ["-c", "3", process.execPath, "-e", "const t=Date.now();while(Date.now()-t<110000);"], { stdio: "ignore" }));
  try {
    report("busy", spawnSync("taskset", ["-c", "3", "npm", "test", "--", "src/index-shutdown", "src/stop-shutdown", "src/upgrade.test.ts",
      "-t", "shutdown exit|463|481/451|471:", "--reporter=verbose", "--maxWorkers=1"], { env, encoding: "utf8", timeout: 170_000 }), started);
  } finally { for (const hog of hogs) hog.kill("SIGKILL"); }
}
