// One fault at a time, each with its own jest cache, over the tests of the form, safety and the call's screen.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const jest = path.resolve(app, "../../node_modules/.bin/jest");
const TESTS = "apps/mobile/__tests__/(reportWords|t033-s3|t041-s5e|t041-s7-p10|t041-s7-p11|t041-s7-p7b|callLayer|callPeerAbsence|signedInApp|requestsChat)";
const wanted = process.argv.slice(2);
for (const fault of wanted.length > 0 ? wanted : ["none", ...Object.keys(require("./faults.js"))]) {
  const run = spawnSync(jest, ["--config", path.join(__dirname, "jest.config.js"), "--runInBand", TESTS], {
    cwd: app, env: { ...process.env, FAULT: fault }, encoding: "utf8",
  });
  const out = `${run.stdout}${run.stderr}`;
  const put = fault === "none" || out.includes(`fault ${fault} put in`);
  const failed = [...new Set(out.match(/● .*/g) ?? [])].filter((line) => line.includes("›")).slice(0, 2).join(" | ");
  console.log(`${fault}: ${put ? "" : "NOT PUT IN "}${run.status === 0 ? "NOT NOTICED" : "noticed"} ${out.match(/Tests: .*/)?.[0] ?? "no result"} ${failed}`);
}
