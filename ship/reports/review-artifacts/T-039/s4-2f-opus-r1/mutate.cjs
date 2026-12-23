// Review scratch: breaks one line of the change at a time in a COPY and says whether the slices' own tests notice.
// Usage: node mutate.cjs <0|1>  (two halves side by side, copy0 and copy1, one jest worker each)
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const half = Number(process.argv[2]);
const copy = path.join(__dirname, `copy${half}`);
const jest = path.join(__dirname, "node_modules/.bin/jest");
const CP = "dev/callPanel.ts", HC = "dev/HarnessCall.tsx", CM = "dev/callMemory.ts", HR = "dev/harnessReport.ts";
const all = [
  ["1381 a writer's error leaves the report", HR, "quietly(() => writeLine(fields))", "writeLine(fields)"],
  ["1381 the report's own listener may throw", HR, "const watched = () => quietly(update);", "const watched = update;"],
  ["1381 the panel's own listener may throw", CP, "const watch = () => quietly(update);", "const watch = update;"],
  ["1381 a reader that throws at once", HR, "      try {\n        asked = read();\n      } catch {\n        asked = Promise.resolve(UNREAD);\n      }", "      asked = read();"],
  ["1382 a rejected Block is not caught", CP, '.catch(() => "failed" as const)', ""],
  ["1382 the count never falls", CM, "  memory.blocking -= 1;\n", ""],
  ["1383 no Blocking", HC, '  if (block === "sending") return BLOCKING_TEXT;\n', ""],
  ["1383 no unknown", HC, '  if (block === "unknown") return BLOCK_UNKNOWN_TEXT;\n', ""],
  ["1383 a failure counts as confirmed", CM, 'memory.block = "failed";', 'memory.block = "confirmed";'],
  ["1383 an older answer settles a failure", CP, "    if (stopped || mine <= known) return;", "    if (stopped) return;"],
  ["1364 Call while a Block is on its way", CP, '(shown === null || shown === "missed")', '(shown !== "unknown")'],
  ["1141 the memory belongs to one panel", CM, "memories.get(runtime) ?? ", ""],
  ["1141 the safety box is not heard", CM, "if (outbox !== null && !hearing.has(memory)) {", "if (false as boolean && outbox !== null) {"],
  ["1141 a later mutual takes the confirmation back", CM, 'if (mutual && memory.block === "failed"', 'if (mutual && memory.block !== "none"'],
  ["1141 a report sent counts as a Block", CM, '      if (request.kind !== "block") return;\n', ""],
  ["1141 the other panels are not told", CP, "      memory.moved.add(moved);\n", ""],
  ["1387 a stopped panel goes on reading", CP, "while (again && !stopped)", "while (again)"],
  ["1387 a stopped panel still draws and asks", CP, "    if (stopped) return;\n    const call", "    const call"],
  ["1387 a stopped panel stays in the memory", CP, "        memory.moved.delete(moved);\n", ""],
  ["1144 the read is not cancelled at the stop", CP, "        cancel?.abort();\n", ""],
  ["1241 the report's state belongs to one screen", HR, "states.get(controller) ?? ", ""],
  ["1241 no readings after a new screen", HR, 'if (seen.connectedAt !== null && seen.last !== null && seen.last !== "ended") startTimer(c!, seen.connectedAt);', ""],
  ["1241 the clock begins anew", CP, "memory.connected.callId !== call.callId)", "true)"],
  ["1366 no end at once", HC, '    if (AppState.currentState === "background") return end();\n', ""],
  ["1366 the later move to the background is not heard", HC, '      if (state === "background") end();\n', ""],
  ["1366 the listener stays after a remount", HC, "      watch.remove();\n", ""],
  ["1366 the screen's own end is remote", HC, "      lines.endedByScreen(runtime.controller);\n", ""],
  ["1366 the timer is gone", HC, "setTimeout(end, REMOUNT_MS)", "setTimeout(() => undefined, REMOUNT_MS)"],
  ["a failed Block of an earlier call stays", CP, '    if (started && memory.block !== "confirmed") memory.block = "none";\n', ""],
  ["a new call takes a confirmed Block away", CP, 'if (started && memory.block !== "confirmed")', "if (started)"],
  ["lost is forgotten with the screen", CP, "lost: memory.lost,\n", "lost: false,\n"],
  ["1363 no words that it did not arrive", HC, 'view.canCall && view.block === "missed" ? BLOCK_MISSED_TEXT : null', "null"],
];

const TESTS = ["t039-s4-1-pairing", "t039-s4-2a-call", "t039-s4-2a-wiring", "t039-s4-2b-report", "t039-s4-2d-screens", "t039-s4-2f-screen"];
const run = () => spawnSync(jest, ["--config", `../copy${half}.jest.json`, "--forceExit", ...TESTS], { cwd: copy, encoding: "utf8", timeout: 40_000 });
const control = run();
if (control.status !== 0) {
  console.log(`STOP: the unchanged copy is red\n${control.stdout}${control.stderr}`.slice(0, 3_000));
  process.exit(1);
}
console.log("control: green");
for (const [index, [name, file, from, to]] of all.entries()) {
  if (index % 2 !== half) continue;
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) {
    console.log(`NOT APPLIED  ${name}`);
    continue;
  }
  writeFileSync(target, original.replace(from, () => to));
  const result = run();
  writeFileSync(target, original);
  const failed = [...`${result.stdout}${result.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]).filter((line) => line !== "Console");
  const said = result.status === null ? "NO RESULT (time limit)" : result.status === 0 ? "GREEN (not noticed)" : "red";
  console.log(`${said}  ${name}${failed.length ? `  <- ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 170)}` : ""}`);
}
