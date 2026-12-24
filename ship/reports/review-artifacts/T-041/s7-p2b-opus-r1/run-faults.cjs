// node run-faults.cjs [fault...]: runs the app's tests of calls and of these slices (not my probes) once for each fault and
// prints which files noticed it. Each fault has its own jest cache folder.
const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const app = join(__dirname, "../../projects/yaarian/apps/mobile");
const jest = join(app, "../../node_modules/.bin/jest");
const tests = "__tests__/(practice|call|unknownFields|liveKit|peer|tokenProvider|signedInAppCallLayer|pr200|surface|safety)";
const asked = process.argv.slice(2);
for (const name of asked.length > 0 ? asked : Object.keys(faults)) {
  const run = spawnSync(jest, ["--config", join(__dirname, "jest.config.cjs"), "--maxWorkers=8", tests], { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: name } });
  const out = `${run.stdout}\n${run.stderr}`;
  writeFileSync(join(__dirname, "logs", `${name}.log`), out);
  const red = [...new Set([...out.matchAll(/^\s+● (.*)$/gm)].map((found) => found[1]))];
  const files = [...new Set([...out.matchAll(/^FAIL .*\/([^/]+)$/gm)].map((found) => found[1]))];
  const applied = out.includes(`FAULT APPLIED ${name}`) ? "" : "NOT APPLIED ";
  console.log(`${name}: ${applied}${run.status === 0 ? "ALL GREEN" : `red ${red.length} in ${files.join(", ")}`}`);
}
