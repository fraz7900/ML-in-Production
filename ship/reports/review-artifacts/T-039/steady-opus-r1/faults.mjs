// One fault at a time in a scratch copy of scripts/, then only the tests concerned. Tracked files are read only.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const yaarian = join(root, "projects", "yaarian");
const work = join(here, "copies");
mkdirSync(work, { recursive: true });
if (!existsSync(join(work, "node_modules"))) symlinkSync(join(yaarian, "node_modules"), join(work, "node_modules"));
cpSync(join(yaarian, "package.json"), join(work, "package.json"));

const SERVERS = "phone-test-servers.ts";
const DELAY = "phone-test-delay.ts";
const CALL = { test: "phone-call-test.test.ts", pattern: "kills child group|ignores SIGINT" };
const RAISED = { test: "phone-test-delay.test.ts", pattern: "raised during a hold|dead link during a hold" };
const RAISED_ONLY = { test: "phone-test-delay.test.ts", pattern: "raised during a hold" };
const oldTest = spawnSync("git", ["show", "9338b127:projects/yaarian/scripts/phone-test-delay.test.ts"], { cwd: root, encoding: "utf8" }).stdout;

const faults = [
  { name: "none", ...CALL, edits: [] },
  { name: "A-noWait", ...CALL, edits: [[SERVERS, "gone = await waitForGroupGone(child.pid!);", "gone = true;"]] },
  { name: "B-killDisarmedBeforeWait", ...CALL, edits: [[SERVERS, "gone = await waitForGroupGone(child.pid!);", "clearTimeout(killTimer); gone = await waitForGroupGone(child.pid!);"]] },
  { name: "C-leftoverStillOk", ...CALL, edits: [[SERVERS, "ok: gone && code === 0", "ok: code === 0"]] },
  { name: "D-neverGivesUp", ...CALL, edits: [[SERVERS, "if (performance.now() >= deadline) return false;", ""]] },
  { name: "E-onlyAfterAbortNotLimit", ...CALL, edits: [[SERVERS, "if (killTimer !== undefined) {\n        gone", "if (killTimer !== undefined && signal?.aborted) {\n        gone"]] },
  { name: "F-raiseIgnoredInHold", ...RAISED, edits: [[DELAY, "if (now < shared.holdUntil) interrupted(now);", ""]] },
  { name: "G-handshakeKeepsOldDelay", ...RAISED, edits: [[DELAY, "if (now < shared.holdUntil) interrupted(now);", "if (now < shared.holdUntil) { shared.holdDelayMs = shared.settings.delayMsPerDirection; for (const link of shared.links) rebook(link, shared); }"]] },
  { name: "H-holdDoesNotRestartHandshake", ...RAISED, edits: [[DELAY, "shared.holdUntil = now + seconds * 1000;\n      interrupted(now);", "shared.holdUntil = now + seconds * 1000;\n      shared.holdDelayMs = shared.settings.delayMsPerDirection; for (const link of shared.links) rebook(link, shared);"]] },
  { name: "I-newTestSlow600", ...RAISED_ONLY, edits: [["phone-test-delay.test.ts", "await sleep(50); // slow on purpose", "await sleep(600); // slow on purpose"]] },
  { name: "J-oldTestPause30", ...RAISED_ONLY, oldTest: true, edits: [["phone-test-delay.test.ts", "    running.hold(0.2);\n    const end = performance.now() + 190;\n    near.write(\"x\");\n    running.set({ delayMsPerDirection: 200 });", "    await sleep(30);\n    running.hold(0.2);\n    const end = performance.now() + 190;\n    near.write(\"x\");\n    running.set({ delayMsPerDirection: 200 });"]] },
];

for (const fault of faults) {
  const scripts = join(work, fault.name, "scripts");
  cpSync(join(yaarian, "scripts"), scripts, { recursive: true });
  if (fault.oldTest) writeFileSync(join(scripts, "phone-test-delay.test.ts"), oldTest);
  for (const [file, from, to] of fault.edits) {
    const path = join(scripts, file);
    const parts = readFileSync(path, "utf8").split(from);
    if (parts.length !== 2) throw new Error(`${fault.name}: found ${parts.length - 1} times`);
    writeFileSync(path, parts.join(to));
  }
  const began = performance.now();
  const res = spawnSync(join(yaarian, "node_modules", ".bin", "tsx"),
    ["--test", `--test-name-pattern=${fault.pattern}`, join(scripts, fault.test)],
    { cwd: work, encoding: "utf8", timeout: 40_000 });
  const out = `${res.stdout}\n${res.stderr}`;
  writeFileSync(join(here, `fault-${fault.name}.log`), out);
  console.log(`${fault.name}: ${res.status === 0 ? "GREEN" : "RED"} in ${Math.round(performance.now() - began)} ms`);
  for (const line of out.split("\n")) {
    if (/^\s+[✔✖] /.test(line) || /is not within|must be gone/.test(line)) console.log(`   ${line.trim().slice(0, 170)}`);
  }
}
