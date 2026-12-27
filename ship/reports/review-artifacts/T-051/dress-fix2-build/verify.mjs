import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";

const backend = new URL("../../projects/yaarian/", import.meta.url);
const config = "../../../../data/dress-fix2/verify-faults.mjs";
const suite = "src/upgrade.test.ts";

async function run(name, filters, { testName, expectedExit = 0, evidence = [] } = {}) {
  const logfile = new URL(`${name}.log`, import.meta.url);
  const log = openSync(logfile, "w");
  const args = ["test", "-w", "@yaarian/backend", "--", "--maxWorkers=1", "--no-fsModuleCache", ...filters];
  if (testName) args.push("--config", config, "-t", testName);
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn("npm", args, { cwd: backend,
        env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_dressfix2_test", DRESS_FIX2_CASE: name },
        stdio: ["ignore", log, log] });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
  }
  const output = readFileSync(logfile, "utf8");
  const count = output.match(/^\s*Tests\s+(.+)$/m)?.[1];
  console.log(`${name}: exit ${code}, ${count ?? "no test count"}`);
  if (code !== expectedExit || !count || !evidence.every((part) => output.includes(part))) {
    throw new Error(`${name}: unexpected result or missing evidence, see ${logfile.pathname}`);
  }
}

const timeoutTest = "gives a whole request a limit";
const unreadTest = "does not read its short answer";
async function faults() {
  await run("stall-408-before", [suite], { testName: timeoutTest, expectedExit: 1,
    evidence: ["loaded-test=stall-408-before", "stall-observation accepted=0 released=true", "expected '' to be 'HTTP/1.1 408"] });
  await run("stall-408-after", [suite], { testName: timeoutTest,
    evidence: ["loaded-test=stall-408-after", "stall-observation accepted=1 released=true"] });
  await run("stall-unread-before", [suite], { testName: unreadTest,
    evidence: ["loaded-test=stall-unread-before", "loaded-fault=keep-refused-upgrade", "stall-observation accepted=0 released=true",
      "fault-observation socket still held"] });
  await run("stall-unread-after", [suite], { testName: unreadTest, expectedExit: 1,
    evidence: ["loaded-test=stall-unread-after", "loaded-fault=keep-refused-upgrade", "stall-observation accepted=1 released=false",
      "fault-observation socket still held", "expected null not to be null"] });
  await run("timeout-ineffective", [suite], { testName: timeoutTest, expectedExit: 1,
    evidence: ["loaded-fault=timeout-ineffective", "expected null not to be null"] });
}

async function cutAndOtherChecks() {
  await run("cut-without-answer", [suite], { testName: timeoutTest, expectedExit: 1,
    evidence: ["loaded-fault=cut-without-answer", "expected '' to be 'HTTP/1.1 408"] });
  await run("readme-and-lock-sites", ["src/settings-list.test.ts", "src/auth/account-status.test.ts", "src/lock-sites"]);
}

async function suites() {
  for (const number of [1, 2, 3]) await run(`upgrade-${number}`, [suite]);
}

const work = process.argv.includes("--remaining-checks") ? [cutAndOtherChecks()] :
  [suites(), (async () => { await faults(); await cutAndOtherChecks(); })()];
const results = await Promise.allSettled(work);
for (const result of results) {
  if (result.status === "rejected") {
    console.error(result.reason.message);
    process.exitCode = 1;
  }
}
