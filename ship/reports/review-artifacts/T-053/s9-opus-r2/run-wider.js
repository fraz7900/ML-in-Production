// The faults that nobody noticed, once more over every test of calls, practice screens, safety and the form.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const jest = path.resolve(app, "../../node_modules/.bin/jest");
const TESTS = "apps/mobile/__tests__/(reportWords|t033|t041|call|practice|signedInApp|requestsChat|surface|behaviour|misc|p2|pr200)";
for (const fault of ["backGivesAll", "shownWhenShut", "placeNotGen", "olderNotForgotten", "lateAnyPerson", "lateShut", "noModal", "noNote"]) {
  const run = spawnSync(jest, ["--config", path.join(__dirname, "jest.config.js"), "--runInBand", TESTS], {
    cwd: app, env: { ...process.env, FAULT: fault }, encoding: "utf8",
  });
  const out = `${run.stdout}${run.stderr}`;
  const failed = [...new Set(out.match(/● .*/g) ?? [])].filter((line) => line.includes("›")).slice(0, 2).join(" | ");
  console.log(`${fault}: ${run.status === 0 ? "NOT NOTICED" : "noticed"} ${out.match(/Tests: .*/)?.[0] ?? "no result"} ${failed}`);
}
