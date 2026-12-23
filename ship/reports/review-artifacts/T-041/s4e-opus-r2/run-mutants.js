// Runs the call tests of the app once per single fault and prints which tests turn red. Two workers.
const { spawnSync } = require("node:child_process");
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const { names } = require(`${root}/data/s4e-opus-r2/mutate-transform.js`);
const patterns = ["__tests__/callPeerAbsence", "__tests__/peerPresenceSdk", "__tests__/callUi", "__tests__/tokenProvider", "__tests__/s4eOpusR1"];
for (const name of ["", ...names]) {
  const out = spawnSync("npx", ["jest", "--maxWorkers=2", "--json", "--silent", "--config", `${root}/data/s4e-opus-r2/jest.config.js`, ...patterns], {
    cwd: `${root}/projects/yaarian/apps/mobile`, env: { ...process.env, S4E_MUT: name }, encoding: "utf8", maxBuffer: 1 << 28,
  });
  const report = JSON.parse(out.stdout.slice(out.stdout.indexOf("{")));
  const red = report.testResults.flatMap((file) => file.status === "failed" && file.assertionResults.length === 0
    ? [`${file.name.split("/").at(-1)}: SUITE FAILED ${file.message.slice(0, 160)}`]
    : file.assertionResults.filter((test) => test.status === "failed").map((test) => `${file.name.split("/").at(-1)}: ${test.title.slice(0, 90)}`));
  console.log(`${name || "(no fault)"}: ${report.numPassedTests} passed, ${red.length} red\n   ${red.slice(0, 3).join("\n   ")}`);
}
