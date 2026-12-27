import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

const upgrade = "src/upgrade.test.ts";
const accept = "src/talk/accept-beside.test.ts";
const talk = [accept, ...["block-closing", "end", "routes"].map((name) => `src/talk/${name}.test.ts`)];
const reuse = "answers an ordinary refused|opens a real WebSocket";
const filesFor = (file) => [file];
const before = process.argv[2] === "before";

async function run(name, config, files, env = {}, pattern, expectedFailures = 0, markers = []) {
  const logfile = new URL(`${before ? "before" : "after"}-${name}.log`, import.meta.url);
  const log = openSync(logfile, "w");
  const args = ["test", "-w", "@yaarian/backend", "--", "--no-fsModuleCache", "--maxWorkers=1", "--reporter=verbose", ...files];
  if (config) args.push("--config", `../../../../data/dress-fix4/${config}.mjs`);
  if (pattern) args.push("-t", pattern);
  let code;
  try {
    const child = spawn("npm", args, { cwd: new URL("../../projects/yaarian/", import.meta.url),
      env: { ...process.env, NO_COLOR: "1", YAARIAN_TEST_DATABASE: "yaarian_dressfix4_test", ...env },
      stdio: ["ignore", log, log] });
    code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("exit", resolve); });
  } finally { closeSync(log); }
  const out = readFileSync(logfile, "utf8");
  const count = out.match(/^\s*Tests\s+(.+)$/m)?.[1];
  console.log(`${name} exit=${code} ${count ?? "no count"}`);
  const failures = Number(count?.match(/\b(\d+) failed\b/)?.[1] ?? 0);
  if (!count || code !== Number(failures > 0) || failures !== expectedFailures || !markers.every((part) => out.includes(part))) {
    throw new Error(`${name}: check ${logfile.pathname}`);
  }
}

const astraUpgrade = (fault, pattern, failures, markers) => run(fault, "astra-upgrade", filesFor(upgrade), { REV: "head", FAULT: fault },
  pattern, failures, [`TEST head ${fault}`, ...markers]);
const opusTalk = (fault, files, pattern, failures, markers) => run(fault, "opus-talk", files, { FILE: "new", FAULT: fault },
  pattern, failures, [`fault_loaded=${fault}`, `fault_ran=${fault}`, ...markers]);

async function firstLane() {
  await run("exclusive", "astra-talk", filesFor(accept), { REV: "head", FAULT: "exclusive" },
    "a yes beside a (cancel|decline):", 2, ["TEST head exclusive", "REVIEW cancel requesting exclusive pair",
      before ? '"not run"' : 'last saw ["advisory"]']);
  await opusTalk("accept_no_keys", filesFor(accept), "a yes beside a (block|closing)", 4,
    [before ? '"not run"' : 'last saw ["transactionid"]']);
  if (!before) {
    await run("wrong-wait-accept-beside", "wrong-wait", filesFor(accept), { DRESS_FIX3_TUPLE: "accept-beside" },
      "judges the facts after the row: the switch went off", 1, ['last saw ["advisory"]']);
  }
}

async function secondLane() {
  await astraUpgrade("http500", "answers an ordinary refused", before ? 0 : 1,
    [`REVIEW refused HTTP cut destroyed=${before}`]);
  await run("stall600", "opus-stall", filesFor(upgrade), { MODE: "stuck", STALL: "600", FILE: "new" },
    "where the answer never goes out", before ? 1 : 0, ["file_loaded=upgrade:new", "stalled=600", "after="]);
  if (!before) {
    await astraUpgrade("reuse", reuse, 2, ["ARM 180ms", "CUT /v1/catalog alreadyClosed=false", "CUT /v1/events alreadyClosed=false"]);
    await run("left_timer", "opus-upgrade", filesFor(upgrade), { FILE: "new", FAULT: "left_timer" }, reuse, 2, ["fault_ran=left_timer"]);
    await run("none-stall", "opus-upgrade", filesFor(upgrade), { FILE: "new", FAULT: "none", STALL: "1" },
      `${reuse}|gives a whole request a limit|a refused old app`, 0, ["file_loaded=new letGo_counts=true stall=1"]);
  }
}

async function parallel(...runs) {
  for (const outcome of await Promise.allSettled(runs)) {
    if (outcome.status === "rejected") { console.error(outcome.reason.message); process.exitCode = 1; }
  }
}

if (process.argv[2] === "accept-pair") {
  await parallel(run("accept-staggered-1", null, filesFor(accept)), (async () => {
    await pause(4_000);
    await run("accept-staggered-2", null, filesFor(accept));
  })());
} else if (process.argv[2] === "suites") {
  await parallel(run("accept-suite-1", null, filesFor(accept)), run("accept-suite-2", null, filesFor(accept)));
  await parallel(run("upgrade-suite", null, filesFor(upgrade)), run("other-talk-suites", null, [talk[1], talk[3]]));
} else {
  await parallel(firstLane(), secondLane());
  await parallel(opusTalk("short_wait", talk, undefined, before ? 5 : 1,
    before ? [] : ["lets nobody pass the daily limit", '+   "4242,', "ExclusiveLock"]));
}
