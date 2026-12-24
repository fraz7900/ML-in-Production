// Review scratch: breaks one line of the fix at a time in a COPY and says whether the slices' own tests notice.
// Usage: node mutate.cjs <0|1>  (two halves side by side, copy0 and copy1, one jest worker each; a cache folder for each fault)
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const half = Number(process.argv[2]);
const copy = path.join(__dirname, `copy${half}`);
const jest = path.join(__dirname, "node_modules/.bin/jest");
const CP = "dev/callPanel.ts", HC = "dev/HarnessCall.tsx", CM = "dev/callMemory.ts", HR = "dev/harnessReport.ts", CH = "dev/CallHarness.tsx";
const all = [
  ["1541 a new set of parts for each parent", CH, "natives.get(scope) ?? createHarnessNative()", "createHarnessNative()"],
  ["1545 the report belongs to the screen", HC, "return { finish: () => Promise.resolve(), close: stop };\n    });", "return { finish: () => Promise.resolve(), close: stop };\n    });\n    return () => lines.watch(runtime.controller, () => Promise.reject(new Error()))();"],
  ["1547 a stopped report still writes blocked", HR, "if (stopped || asked === null", "if (asked === null"],
  ["1552 the late confirmation is not heard", HR, 'if (request.kind === "block") quietly(() => blocked(request.accountId));', ""],
  ["1552 blocked carries the present call", HR, 'p: "blocked", c: asked.call', 'p: "blocked", c'],
  ["1552 blocked twice", HR, "asked.told || ", ""],
  ["1542 a 5xx counts as a refusal", CP, " && error.status < 500", ""],
  ["1542 every failure is a refusal", CP, "refusal ? \"refused\" : \"unknown\"", "\"refused\""],
  ["1542 the consent read says refused while not known", CM, "zzz", "zzz"],
  ["1542 refused by the server wins over not known", CP, "(open === null && refusedByServer)", "refusedByServer"],
  ["wrap stays behind", CP, "if (send !== undefined) api.block = send;", ""],
  ["1543 any account's Block counts", CP, "if (memory.peer !== null && memory.blocked.has(memory.peer))", "if (memory.blocked.size > 0)"],
  ["1544 an old Call button acts", CP, "      if (retired()) return;\n      watch();\n      if (view.canCall)", "      watch();\n      if (view.canCall)"],
  ["1544 an old Call button writes its line", HC, "            if (panel.retired?.()) return; // a button", "            // a button"],
  ["1549 an old hear button acts", HC, "            if (panel.retired?.() || panel.getSnapshot().call !== view.call) return; // F-T-039-1549\n", ""],
  ["1550 a closing session still reads", CP, "const retired = () => stopped || !alive();", "const retired = () => stopped;"],
  ["1551 a rebuilt parent pairs again", CH, "    if (scope !== undefined && pairs.has(scope)) return undefined;\n", ""],
  ["1521 the box keeps a refused Block", CM, "    memory.stale = result === \"refused\";\n", ""],
  ["1521 the box is not swept at a new call", CM, "  if (outbox !== null) sweep(memory, outbox);\n", ""],
  ["1521 a report goes with the Block's entry", CM, 'if (request.kind === "report") outbox.keep(request, person.name);', ""],
  ["1522 no cable sentence", HC, 'checking === "long" ? BLOCK_CABLE_TEXT : BLOCK_UNKNOWN_TEXT', "BLOCK_UNKNOWN_TEXT"],
  ["1522 answered is never set", CP, "    answered = true;\n", ""],
  ["1546 the timer is not stopped at the end", HR, 'if (next === "ended" && seen.connectedAt !== null) {\n        stopTimer();', 'if (next === "ended" && seen.connectedAt !== null) {'],
  ["the screen's own end writes a tap", HR, "!closing && !seen.noTap", "!closing"],
  ["noTap stays for the next End", HR, "      seen.noTap = false;\n", ""],
  ["1524 a Report counts as a Block", CM, '      if (request.kind !== "block") return;\n', ""],
  ["1524 an old failed Block stays after a new call", CM, '  memory.block = "none";\n', ""],
  ["1524 a new call takes a confirmed Block away", CM, '  if (memory.block === "confirmed") return;\n  memory.stale', "  memory.stale"],
  ["a refusal settles an earlier unknown", CM, ' && !(result === "refused" && memory.block === "failed")', ""],
  ["a late periodic reading after the session", HR, "if (last || !stopped) write", "write"],
];

const TESTS = ["t039-s4-1-pairing", "t039-s4-2a-call", "t039-s4-2a-wiring", "t039-s4-2b-report", "t039-s4-2d-screens", "t039-s4-2f-screen"];
const run = (cache) => spawnSync(jest, ["--config", `../copy${half}.jest.json`, "--cacheDirectory", path.join(__dirname, "caches", cache), "--forceExit", ...TESTS], { cwd: copy, encoding: "utf8", timeout: 60_000 });
const control = run(`control${half}`);
if (control.status !== 0) {
  console.log(`STOP: the unchanged copy is red\n${control.stdout}${control.stderr}`.slice(0, 3_000));
  process.exit(1);
}
console.log("control: green");
for (const [index, [name, file, from, to]] of all.entries()) {
  if (index % 2 !== half || from === "zzz") continue;
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) {
    console.log(`NOT APPLIED  ${name}`);
    continue;
  }
  writeFileSync(target, original.replace(from, () => to));
  const result = run(`fault${index}`);
  writeFileSync(target, original);
  const failed = [...`${result.stdout}${result.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]).filter((line) => line !== "Console");
  const said = result.status === null ? "NO RESULT (time limit)" : result.status === 0 ? "GREEN (not noticed)" : "red";
  console.log(`${said}  ${name}${failed.length ? `  <- ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 170)}` : ""}`);
}
