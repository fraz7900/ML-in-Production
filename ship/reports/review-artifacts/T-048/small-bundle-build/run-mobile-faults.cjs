const { spawnSync } = require("node:child_process");
const { closeSync, openSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const cwd = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
for (const [fault, expected] of [["started", 2], ["sendAgain", 2], ["reportAfterBlock", 1], ["reportOnWayReset", 1]]) {
  const marks = path.join(__dirname, fault + ".marks");
  writeFileSync(marks, "");
  const logPath = path.join(__dirname, fault + "-fault.log");
  const output = openSync(logPath, "w");
  let run;
  try {
    run = spawnSync(process.execPath, ["../../node_modules/jest/bin/jest.js", "--no-cache", "--runInBand",
      "--config", path.join(__dirname, "jest-fault.cjs"), "safetyOutboxClose.test.ts"], {
      cwd, stdio: ["ignore", output, output], env: { ...process.env, OUTBOX_FAULT: fault },
    });
  } finally {
    closeSync(output);
  }
  if (run.error) throw run.error;
  const log = readFileSync(logPath, "utf8");
  const seen = readFileSync(marks, "utf8");
  console.log(fault, run.status, seen.trim(), log.match(/Tests:.*$/m)?.[0]);
  if (run.status !== 1 || !seen.includes("Executed " + fault) || !log.includes("assert.deepStrictEqual") ||
      !new RegExp("Tests:\\s+" + expected + " failed").test(log)) process.exitCode = 1;
}
