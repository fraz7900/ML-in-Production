import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";

const phase = process.argv[2];
const before = phase === "before";
const upgrade = "src/upgrade.test.ts";
const accept = "src/talk/accept-beside.test.ts";
const reuse = "answers an ordinary refused|opens a real WebSocket";
const stuck = "where the answer never goes out";
const closing = "keeps three closings behind a yes";

async function run(name, { file = upgrade, config, pattern, env, failed = 0, marker, core = false } = {}) {
  const logPath = new URL(`${phase}-${name}.log`, import.meta.url);
  const log = openSync(logPath, "w");
  const args = ["test", "-w", "@yaarian/backend", "--", "--no-fsModuleCache", "--maxWorkers=1", "--reporter=verbose", file];
  if (pattern) args.push("-t", pattern);
  if (config) args.push("--config", `../../../../data/dress-fix5/${config}.mjs`);
  let code;
  try {
    const child = spawn(core ? "taskset" : "npm", core ? ["-c", "2", "npm", ...args] : args, {
      cwd: new URL("../../projects/yaarian/", import.meta.url),
      env: { ...process.env, NO_COLOR: "1", YAARIAN_TEST_DATABASE: "yaarian_dressfix5_test", ...env },
      stdio: ["ignore", log, log],
    });
    code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("exit", resolve); });
  } finally { closeSync(log); }
  const out = readFileSync(logPath, "utf8");
  const count = out.match(/^\s*Tests\s+(.+)$/m)?.[1];
  console.log(`${name} exit=${code} ${count ?? "no count"}`);
  const actual = Number(count?.match(/\b(\d+) failed\b/)?.[1] ?? 0);
  if (!count || code !== Number(actual > 0) || (failed !== null && failed !== actual) || (marker && !marker.test(out)) ||
    out.includes("ZodError")) {
    throw new Error(`${name}: check ${logPath.pathname}`);
  }
}

const timing = (name, mode, pattern, failed, marker, env = {}) => run(name, {
  config: "timing", pattern, failed, marker, env: { MODE: mode, REV: phase, ...env },
});
const delay = (ms) => before ? reuse : `(?:${reuse}).*with a ${ms} ms reuse delay`;

const proofs = [
  () => timing("stale", "stale", delay(0), before ? 0 : 2, /PROBE reuse check \/v1\/events/),
  () => timing("cut", "cut", delay(300), 2, /PROBE cut 500 false/),
  () => run("left-timer", { config: "left-timer", pattern: reuse, failed: before ? 2 : 3,
    env: { FILE: "new", FAULT: "left_timer" }, marker: /fault_ran=left_timer/ }),
  () => run("reuse", { config: "reuse", pattern: reuse, failed: before ? 2 : 4,
    env: { REV: "head", FAULT: "reuse" }, marker: /CUT \/v1\/events alreadyClosed=false/ }),
  () => timing("first", "first", "no answer at all", before ? 1 : 0, /PROBE stalled 600 before accept 0/),
  () => timing("preaccept", "preaccept", stuck, before ? null : 0, /PROBE stalled 600 before accept 0/),
  ...[0, 200, 450].map((at) => () => timing(`stall-${at}`, "stall", stuck, before && at === 450 ? 1 : 0,
    new RegExp(`PROBE stalled 600 at ${at}`), { STALL_AT: String(at) })),
  () => timing("early", "early", stuck, 1, /PROBE cut early 2200/),
  () => run("short-yes", { file: accept, config: "opus", pattern: closing, failed: before ? 1 : 0,
    env: { FILE: "new", FAULT: "short_yes" }, marker: /fault_ran=short_yes/ }),
];

async function batch(jobs) {
  const results = await Promise.allSettled(jobs.map((job) => job()));
  for (const result of results) if (result.status === "rejected") {
    console.error(result.reason.message);
    process.exitCode = 1;
  }
}

if (phase === "before-clean") {
  const reference = { config: "timing", env: { REV: "before", MODE: "clean" }, marker: /TEST before clean/ };
  await batch([() => run("core2-a", { ...reference, core: true }), () => run("core2-b", { ...reference, core: true })]);
  await batch([() => run("standalone", reference)]);
} else if (phase === "suites" || phase === "core-recheck") {
  await batch([() => run("upgrade-core2-a", { core: true }), () => run("upgrade-core2-b", { core: true })]);
  if (phase === "suites") {
    await batch([() => run("upgrade"), () => run("accept-closing", { file: accept, pattern: closing })]);
  }
} else {
  const only = process.argv[3];
  if (only === "reuse") {
    await batch(proofs.slice(0, 2));
    await batch(proofs.slice(2, 4));
  } else if (only) await batch([proofs[Number(only)]]);
  else for (let i = 0; i < proofs.length; i += 2) await batch(proofs.slice(i, i + 2));
}
