// The faults that survived run-faults.js, against every mobile test that touches the changed code, then against my own cases.
const { spawnSync, execFileSync } = require("node:child_process");
const path = require("node:path");

const mobile = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const jest = path.join(mobile, "../../node_modules/.bin/jest");
const touching = execFileSync("grep", ["-rlE", "peerLabel|SafetyPanel|safetyOutbox|createCallRuntime|callRuntimeFor|CallLayer|SignedInApp", "__tests__"], { cwd: mobile, encoding: "utf8" }).trim().split("\n");
for (const fault of ["keptOnClose", "oldName", "reportSaysBlocked"]) {
  for (const [name, tests] of [["repo", touching], ["mine", ["s5eOpusR1Panel"]]]) {
    const run = spawnSync(jest, ["--config", path.join(__dirname, "jest.fault.config.js"), "--runInBand", ...tests], {
      cwd: mobile, env: { ...process.env, S5E_FAULT: fault }, encoding: "utf8", maxBuffer: 1 << 28,
    });
    const out = run.stdout + run.stderr;
    const red = [...new Set(out.split("\n").filter((line) => line.trim().startsWith("●")).map((line) => line.trim().slice(2, 150)))];
    console.log(`${fault} / ${name}: exit ${run.status}; ${(out.match(/^Tests:.*$/m) ?? ["no tests line"])[0]} ${red.slice(0, 3).join(" | ")}`);
  }
}
