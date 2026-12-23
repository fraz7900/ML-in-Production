// Runs the call tests of the app once per single fault and prints which test files turn red. Two workers.
const { spawnSync } = require("node:child_process");
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const { names } = require(`${root}/data/s4e-opus-r1/mutate-transform.js`);
const patterns = ["__tests__/callPeerAbsence", "__tests__/peerPresenceSdk", "__tests__/callUi", "__tests__/sdkMediaRoom", "__tests__/liveKitMedia", "s4e-opus-r1/token-refusal"];
for (const name of ["", ...names]) {
  const out = spawnSync("npx", ["jest", "--maxWorkers=2", "--json", "--silent", "--config", `${root}/data/s4e-opus-r1/jest.config.js`, ...patterns], {
    cwd: `${root}/projects/yaarian/apps/mobile`, env: { ...process.env, S4E_MUT: name }, encoding: "utf8", maxBuffer: 1 << 28,
  });
  const start = out.stdout.indexOf("{");
  const report = JSON.parse(out.stdout.slice(start));
  const red = report.testResults.flatMap((file) => file.status === "failed" && file.assertionResults.length === 0
    ? [`${file.name.split("/").at(-1)}: SUITE FAILED ${file.message.slice(0, 160)}`]
    : file.assertionResults.filter((test) => test.status === "failed").map((test) => `${file.name.split("/").at(-1)}: ${test.title.slice(0, 80)}`));
  console.log(`${name || "(no fault)"}: ${report.numPassedTests} passed, ${red.length} red\n   ${red.slice(0, 4).join("\n   ")}`);
}
