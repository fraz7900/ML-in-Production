// node run-faults.js : runs the PR's own tests (not mine) under each fault and prints which turn red.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { FAULTS } = require("./mutate-transform.js");

const mobile = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const jest = path.join(mobile, "../../node_modules/.bin/jest");
const tests = ["t041-s5e-block", "t041-s5e-name", "signedInAppCallLayer", "t033-s3e-safety-notice", "t033-s3f-two-lines", "t033-s3f-front", "callLayer", "callRuntime", "t033-s3f-one-report"];
for (const fault of Object.keys(FAULTS)) {
  const run = spawnSync(jest, ["--config", path.join(__dirname, "jest.fault.config.js"), "--runInBand", ...tests.map((name) => `__tests__/${name}`)], {
    cwd: mobile,
    env: { ...process.env, S5E_FAULT: fault },
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const out = run.stdout + run.stderr;
  const red = [...new Set(out.split("\n").filter((line) => line.trim().startsWith("●")).map((line) => line.trim().slice(2, 150)))];
  console.log(`${fault}: exit ${run.status}; ${(out.match(/^Tests:.*$/m) ?? ["no tests line"])[0]}`);
  for (const line of red.slice(0, 5)) console.log(`   ${line}`);
}
