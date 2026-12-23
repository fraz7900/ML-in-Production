/** Usage: node show.cjs <mobile copy> <test file>...: one line per test. */
const { spawnSync } = require("node:child_process");
const [, , dir, ...files] = process.argv;
const result = spawnSync("npx", ["--no-install", "jest", "-i", "--json", "--cacheDirectory", "../../../jest-cache", "--runTestsByPath", ...files], {
  cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, timeout: 170_000,
});
const start = result.stdout.indexOf('{"num');
if (start < 0) throw new Error(result.stderr.slice(0, 1000));
for (const file of JSON.parse(result.stdout.slice(start)).testResults) {
  if (file.assertionResults.length === 0) console.log(file.message.slice(0, 500));
  for (const test of file.assertionResults) {
    const got = /Received: +(.*)/.exec(test.failureMessages.join("\n"));
    console.log(`${test.status === "passed" ? "pass" : "FAIL"}  ${test.fullName}${got ? `  -> ${got[1].slice(0, 60)}` : ""}`);
  }
}
