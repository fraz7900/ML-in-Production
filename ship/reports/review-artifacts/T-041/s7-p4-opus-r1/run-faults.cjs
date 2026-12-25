// node run-faults.cjs [fault...]: runs the four slices' own tests once for each fault, ONE at a time, each with its own cache
// folder (cache/<fault>). Prints which tests noticed it; the whole output is in logs/<fault>.log.
const { spawnSync } = require("node:child_process");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const app = join(__dirname, "../../projects/yaarian/apps/mobile");
const jest = join(app, "../../node_modules/.bin/jest");
const pattern = "__tests__/(practiceRuntime|askJoiner|practiceScope|signedInAppPractice)";
const given = process.argv.slice(2);
const names = given.length > 0 ? given : ["none", ...Object.keys(faults)];

mkdirSync(join(__dirname, "logs"), { recursive: true });
for (const name of names) {
  const env = { ...process.env, FAULT: name === "none" ? "" : name };
  const run = spawnSync(jest, ["--config", join(__dirname, "jest.config.cjs"), "--runInBand", pattern], { cwd: app, env, encoding: "utf8" });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(join(__dirname, "logs", `${name}.log`), out);
  const red = [...new Set([...out.matchAll(/^\s+● (.*)$/gm)].map((found) => found[1]))];
  const applied = name === "none" || out.includes(`FAULT APPLIED ${name}`) ? "" : "NOT APPLIED ";
  const total = /^Tests:.*$/m.exec(out)?.[0] ?? "no total";
  console.log(`${name}: ${applied}${run.status === 0 ? `ALL GREEN (${total})` : `red ${red.length}: ${red[0]}`}`);
}
