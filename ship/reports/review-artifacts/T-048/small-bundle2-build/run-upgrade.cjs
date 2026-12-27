const { spawn, execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const cwd = path.resolve(__dirname, "../../projects/yaarian/services/backend");
const { Client } = require(require.resolve("pg", { paths: [cwd] }));
const url = readFileSync(path.join(cwd, "src/config.ts"), "utf8").match(/database.default\("(postgresql:[^"]+)"/)[1];
if (new URL(url).hostname !== "127.0.0.1") throw new Error("Expected loopback");
const admin = new Client({ connectionString: new URL("/postgres", url).href, connectionTimeoutMillis: 3000 });
const affinity = execFileSync("taskset", ["-pc", String(process.pid)], { encoding: "utf8" }).match(/:\s*(\d+)/)[1];

function run(name, { limit, stall, full, shared, expectedFailure, plain } = {}) {
  const env = { ...process.env, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1",
    DATABASE_URL: new URL("/yaarian_smallbundle_test", url).href, YAARIAN_TEST_DATABASE: "yaarian_smallbundle_test",
    REDIS_URL: "redis://127.0.0.1:6379", NO_COLOR: "1" };
  if (limit !== undefined) env.PROBE_LIMIT = String(limit);
  if (stall !== undefined) env.PROBE_STALL = String(stall);
  const args = ["../../node_modules/vitest/vitest.mjs", "run", "--maxWorkers=1", "--no-fsModuleCache",
    "--no-cache", "src/upgrade.test.ts", "--reporter=verbose"];
  if (!plain) args.push("--config", path.join(__dirname, "upgrade-probe.mjs"));
  if (!full) args.push("-t", "no answer at all");
  const child = shared
    ? spawn("taskset", ["-c", affinity, process.execPath, ...args], { cwd, env })
    : spawn(process.execPath, args, { cwd, env });
  return new Promise((resolve, reject) => {
    let log = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { log += chunk; });
    child.on("error", reject);
    child.on("close", (status) => {
      writeFileSync(path.join(__dirname, name + ".log"), log);
      const markers = log.split("\n").filter((line) =>
        /TEST LOADED|STALLED|PAUSE ENDED|DELAYED UPGRADE SEEN|APP LOADED|TIMER (ARMING|FIRED|OMITTED)|ELAPSED FROM ARMING|^\s*Tests\s|^AssertionError:|^Error: Server did not set/.test(line));
      console.log(name, "status", status, shared ? "core " + affinity : "", markers.join(" | "));
      const timer = limit === undefined || (limit === 0 ? log.includes("TIMER OMITTED")
        : log.includes("TIMER ARMING " + limit) && log.includes("TIMER FIRED " + limit));
      const stalled = stall === undefined || log.includes("STALLED " + stall + " ");
      const delayedUpgrade = stall !== "after-pause" || /PAUSE ENDED[\s\S]*STALLED after-pause[\s\S]*DELAYED UPGRADE SEEN/.test(log);
      const ran = log.includes("TEST LOADED") && log.includes("APP LOADED") && timer && stalled && delayedUpgrade &&
        /Tests\s.+(?:passed|failed)/.test(log);
      const passed = expectedFailure ? status === 1 && log.includes(expectedFailure) : status === 0;
      resolve((plain ? /Tests\s+38 passed \(38\)/.test(log) : ran) && passed);
    });
  });
}

async function main() {
  await admin.connect();
  await admin.query("CREATE DATABASE yaarian_smallbundle_test");
  try {
    if (process.argv.includes("--plain")) {
      if (!(await run("full-after-comment", { full: true, plain: true }))) process.exitCode = 1;
      return;
    }
    const early = "to be greater than 2500";
    const stalls = ["after-arm", "before-arm", "gap", "preaccept", 0, 200, 450, "after-pause"];
    const cases = [
      ["early2200", { limit: 2200, expectedFailure: early }],
      ...stalls.flatMap((stall) => [
        ["clean-" + stall, { stall }],
        ["early2200-" + stall, { limit: 2200, stall, expectedFailure: early }],
      ]),
      ["never", { limit: 0, expectedFailure: "Server did not set the upgrade timeout" }],
    ];
    let valid = true;
    for (const [name, options] of cases) {
      if (!(await run(name, options))) valid = false;
    }
    if (!(await run("full", { full: true }))) valid = false;
    const shared = await Promise.allSettled([run("full-shared-a", { full: true, shared: true }),
      run("full-shared-b", { full: true, shared: true })]);
    if (shared.some((result) => result.status !== "fulfilled" || !result.value)) valid = false;
    if (!valid) process.exitCode = 1;
  } finally {
    await admin.query("DROP DATABASE yaarian_smallbundle_test");
    console.log("Dropped yaarian_smallbundle_test");
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => admin.end());
