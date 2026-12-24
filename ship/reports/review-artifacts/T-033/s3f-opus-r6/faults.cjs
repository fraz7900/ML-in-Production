// Runs the author's one-report and safety-notice tests once for each deliberate fault, one worker, one cache folder each.
const { spawnSync } = require("node:child_process");
const MOBILE = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian/apps/mobile";
for (const name of process.argv.slice(2)) {
  const run = spawnSync("../../node_modules/.bin/jest", ["--runInBand", "--config", `${__dirname}/jest.cjs`, "--testPathPatterns", "__tests__/t033-s3(f-one|e-safety)"], {
    cwd: MOBILE,
    env: { ...process.env, MUT: name },
    encoding: "utf8",
  });
  const out = `${run.stdout}${run.stderr}`;
  const red = [...new Set(out.split("\n").filter((line) => line.includes("●")).map((line) => line.trim().slice(0, 130)))];
  process.stdout.write(`${name}: ${out.match(/^Tests:.*$/m)?.[0] ?? out.slice(0, 400)}\n${red.map((line) => `    ${line}\n`).join("")}`);
}
