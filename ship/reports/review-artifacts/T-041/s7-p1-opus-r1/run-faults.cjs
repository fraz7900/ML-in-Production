// node run-faults.cjs <set> [fault...]: runs the named test files once for each fault and prints which tests noticed it.
const { spawnSync } = require("node:child_process");
const { writeFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const app = join(__dirname, "../../projects/yaarian/apps/mobile");
const jest = join(app, "../../node_modules/.bin/jest");
const sets = {
  slice: ["practiceApi.test", "practiceCallApi.test", "unknownFields.test"],
  near: ["practiceApi.test", "practiceCallApi.test", "unknownFields.test", "callApi", "callReads", "callController", "surface", "installId", "misc.test", "apiClient"],
  app: ["/__tests__/"],
};
const [set, ...asked] = process.argv.slice(2);
const names = asked.length > 0 ? asked : Object.keys(faults);
mkdirSync(join(__dirname, "logs"), { recursive: true });
for (const name of names) {
  // `related`: every test of the app that imports the faulty file, directly or not; my own probes are left out.
  const picked = set === "related" ? ["--maxWorkers=3", "--testPathIgnorePatterns", "/node_modules/", "/probes/", "--findRelatedTests", faults[name][0]] : sets[set];
  const run = spawnSync(jest, ["--config", join(__dirname, "jest.config.cjs"), ...picked], {
    cwd: app, encoding: "utf8", env: { ...process.env, FAULT: name },
  });
  const out = `${run.stdout}\n${run.stderr}`;
  writeFileSync(join(__dirname, "logs", `${set}-${name}.log`), out);
  const applied = out.includes(`FAULT APPLIED ${name}`);
  const red = [...new Set([...out.matchAll(/^\s+● (.*)$/gm)].map((found) => found[1]))];
  console.log(`${name}: ${applied ? "" : "NOT APPLIED "}${run.status === 0 ? "ALL GREEN" : `red ${red.length}: ${red.slice(0, 2).join(" | ")}`}`);
}
