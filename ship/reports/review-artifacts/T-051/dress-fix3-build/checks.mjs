import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";

const checkout = new URL("../../projects/yaarian/", import.meta.url);
const upgrade = "src/upgrade.test.ts";
const reuse = "answers an ordinary refused|opens a real WebSocket";
const refusal = "a refused old app";
const timeout = "gives a whole request a limit";
const tuple = "a block of C and a create to B wait for one row, the ender first";

async function run(name, { files = [upgrade], pattern, config, env, failed = 0, markers = [], sharedCore, db = "yaarian_dressfix3_test" } = {}) {
  const logfile = new URL(`${name}.log`, import.meta.url);
  const log = openSync(logfile, "w");
  const args = ["test", "-w", "@yaarian/backend", "--", "--no-fsModuleCache", "--maxWorkers=1", ...files];
  if (pattern) args.push("-t", pattern);
  if (config) args.push("--config", `../../../../data/dress-fix3/${config}.mjs`);
  let code;
  try {
    const child = spawn(sharedCore ? "taskset" : "npm", sharedCore ? ["-c", "2", "npm", ...args] : args, {
      cwd: checkout, env: { ...process.env, YAARIAN_TEST_DATABASE: db, ...env }, stdio: ["ignore", log, log],
    });
    code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("exit", resolve); });
  } finally { closeSync(log); }
  const out = readFileSync(logfile, "utf8");
  const count = out.match(/^\s*Tests\s+(.+)$/m)?.[1];
  console.log(`${name} exit=${code} ${count ?? "no count"}`);
  const actual = Number(count?.match(/\b(\d+) failed\b/)?.[1] ?? 0);
  if (!count || code !== Number(failed > 0) || failed !== actual || !markers.every((part) => out.includes(part))) {
    throw new Error(`Unexpected result in ${logfile.pathname}`);
  }
}

const astra = (phase, fault, pattern, failed, markers) => run(`${phase}-astra-${fault}`, {
  config: "astra", pattern, failed, env: { REV: "head", FAULT: fault }, markers: [`TEST head ${fault}`, ...markers],
});
const opus = (phase, fault, pattern, failed, stall) => run(`${phase}-opus-${fault}${stall ? "-stall" : ""}`, {
  config: "opus", pattern, failed, env: { FILE: "new", FAULT: fault, STALL: stall ? "1" : "" },
  markers: [`fault_loaded=${fault}`, `file_loaded=new letGo_counts=true stall=${stall ? "1" : ""}`,
    ...(fault === "none" ? [] : [`fault_ran=${fault}`])],
});
const transient = (phase, failed) => run(`${phase}-tuple`, { files: ["src/talk/block-closing.test.ts"], pattern: tuple,
  config: "tuple", env: { DRESS_FIX3_TUPLE: "transient" }, failed,
  markers: ["tuple_loaded=transient", "real_wait=advisory released=account_key_B", ...(failed ? ["[ 'transactionid' ], []"] : [])],
});

async function upgradeProofs(phase) {
  const after = phase === "after";
  await astra(phase, "reuse", reuse, after ? 2 : 0, ["ARM 180ms", "CUT"]);
  await astra(phase, "late", refusal, Number(after), ["DELAY 650ms"]);
  await astra(phase, "wrong", refusal, 1, ["WRONG 409"]);
  await opus(phase, "left_timer", reuse, Number(after));
  await opus(phase, "short_keepalive", reuse, Number(after));
  if (after) await opus(phase, "none", `${timeout}|${refusal}|${reuse}`, 0, true);
}

async function firstPass() {
  for (const [fault, target, failed, markers] of [
    ["stall-408-after", timeout, 0, ["accepted=1 released=true"]],
    ["stall-unread-after", "does not read its short answer", 1, ["accepted=1 released=false", "socket still held"]],
    ["timeout-ineffective", timeout, 1, ["loaded-fault=timeout-ineffective", "expected null not to be null"]],
    ["cut-without-answer", timeout, 1, ["loaded-fault=cut-without-answer", "expected '' to be 'HTTP/1.1 408"]],
  ]) {
    await run(`first-pass-${fault}`, { config: "first-pass", pattern: target, failed, markers, env: { DRESS_FIX2_CASE: fault } });
  }
}

async function talkProofs() {
  await transient("after", 0);
  for (const [file, pattern] of [
    ["block-closing", tuple],
    ["accept-beside", "judges the facts after the row: the switch went off"],
    ["end", "judges the time after the row is locked"],
    ["routes", "waits for a sweep that holds the old row"],
  ]) {
    await run(`wrong-wait-${file}`, { files: [`src/talk/${file}.test.ts`], pattern, failed: 1,
      markers: [`tuple_loaded=${file}`, "last saw", file === "routes" ? 'last saw [{"locktype":"advisory"' : 'last saw ["advisory"]'],
      config: "tuple", env: { DRESS_FIX3_TUPLE: file } });
  }
}

const parallel = async (...work) => {
  for (const result of await Promise.allSettled(work)) {
    if (result.status === "rejected") { console.error(result.reason.message); process.exitCode = 1; }
  }
};

const upgradeSuites = async () => {
  await parallel(run("upgrade-1", { sharedCore: true }), run("upgrade-2", { sharedCore: true }));
  await parallel(run("upgrade-3"), run("lock-sites", { files: ["src/lock-sites"] }));
};
const talkSuites = () => parallel(run("talk-a", { files: ["src/talk/"] }),
  run("talk-b", { files: ["src/talk/"], db: "yaarian_dressfix3b_test" }));

switch (process.argv[2]) {
  case "before": await parallel(upgradeProofs("before"), transient("before", 1)); break;
  case "before-tuple": await transient("before", 1); break;
  case "after": await parallel((async () => { await upgradeProofs("after"); await firstPass(); })(), talkProofs()); break;
  case "upgrade": await upgradeSuites(); break;
  case "talk": await talkSuites(); break;
  case "talk-proofs": await talkProofs(); break;
  case "all": await parallel((async () => { await upgradeProofs("after"); await firstPass(); })(), talkProofs());
    await upgradeSuites();
    await talkSuites();
    break;
  default: throw new Error("Specify before, before-tuple, after, upgrade, or talk");
}
