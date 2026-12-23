// Runs the test file that should notice each breakage; two at a time, one worker each. Prints the failed test names.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SCAN = ["src/lock-sites.pstatic-s5d2.test.ts", "-t", "T-048"];
const REPLACE = ["src/auth/replace.test.ts"];
const jobs = [
  ["base", SCAN], ["base", REPLACE],
  ["r1_profile_any_status", REPLACE], ["r3_settings_no_check", REPLACE], ["r2_profile_unset_shown", ["src/backend.test.ts", "-t", "registers an adult pseudonymous"]],
  ["s1_shared_rule", SCAN], ["s2_cast_spaces", SCAN], ["s3_two_ints_case", SCAN], ["s4_shared_case", SCAN],
  ["s5_status_helper_listed", SCAN], ["s6_session_case", SCAN],
  ["t1_no_account_key", REPLACE], ["t2_any_value", REPLACE], ["t3_profile_not_repeated", REPLACE],
];
const only = process.argv.slice(2);
const queue = jobs.filter(([name]) => only.length === 0 || only.includes(name));

const run = ([name, args]) => new Promise((resolve) => {
  const cwd = join(here, "copies", name, "services/backend");
  const started = Date.now();
  execFile(join(cwd, "../../node_modules/.bin/vitest"), ["run", ...args, "--maxWorkers=1", "--testTimeout=20000", "--hookTimeout=20000", "--reporter=json", `--outputFile=${join(here, `report-${name}-${args[0].split("/").pop()}.json`)}`],
    { cwd, maxBuffer: 1 << 28, timeout: 170_000 }, (error, stdout, stderr) => {
      let line;
      try {
        const report = JSON.parse(readFileSync(join(here, `report-${name}-${args[0].split("/").pop()}.json`), "utf8"));
        const failed = report.testResults.flatMap((file) => file.assertionResults).filter((test) => test.status === "failed").map((test) => test.title);
        line = `passed ${report.numPassedTests}, failed ${report.numFailedTests}${failed.length ? `\n    ${failed.slice(0, 8).join("\n    ")}` : ""}`;
      } catch { line = `NO REPORT ${error?.message?.slice(0, 200)} ${stderr.slice(-300)}`; }
      console.log(`${name} [${args[0]}] ${Math.round((Date.now() - started) / 1000)} s: ${line}`);
      resolve();
    });
});
const worker = async () => { for (let job = queue.shift(); job; job = queue.shift()) await run(job); };
await Promise.all([worker(), worker()]);
