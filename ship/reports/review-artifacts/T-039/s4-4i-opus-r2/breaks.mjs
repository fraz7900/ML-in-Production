// From the worktree root: node data/s4-4i-opus-r1/breaks.mjs 0|1   Deliberate breakages in a COPY of the scripts; do the author's tests notice?
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url));
const project = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const half = Number(process.argv[2] ?? 0);
const BREAKS = [
  ["none", "phone-call-test.ts", "", ""],
  ["no look after the connection stands", "phone-call-test.ts", "onDatabaseCreating: holdDatabase,", ""],
  ["a lost CREATE is not a leftover", "phone-call-test-messages.ts", "it may exist: ${plannedDb}", "never: ${plannedDb}"],
  ["refused counts as uncertain", "phone-test-steps.ts", 'if (answer === "refused") {', "if (false) {"],
  ["--stop does not try the note first", "phone-test-stop.ts", "if (!writeNote(deps.notePath, note)) {", "if (false) {"],
  ["--stop goes on after a failed write behind the force-stop", "phone-test-stop.ts", "if (!keep()) return halt(true);", "keep();"],
  ["--stop goes on after a failed write behind a removal", "phone-test-stop.ts", "if (!keep()) return halt(ours);", "keep();"],
  ["--stop does not try before the force-stop", "phone-test-stop.ts", "if (phone.appOpened) {\n      if (!keep()) return halt(false);", "if (phone.appOpened) {"],
  ["the real command has one lock for each folder", "phone-call-test-deps.ts", 'lockName: "computer",', ""],
  ["the lock name is not passed on", "phone-call-test.ts", "acquireRunGuard(deps.notePath, deps.lockName)", "acquireRunGuard(deps.notePath)"],
  ["no wait for commands that are out", "phone-call-test.ts", "await waitForAdb(adbCalls, deps.adbWaitMs ?? ADB_WAIT_MS, phoneName, say);", ""],
  ["the wait is shorter than an adb call", "phone-call-test.ts", "ADB_CALL_TIMEOUT_MS + 5_000", "5_000"],
  ["commands of steps 5 and 6 are not remembered", "phone-call-test.ts", "deps: { ...deps, execAdb: adbCalls.exec },", "deps,"],
  ["Ctrl-C ends --stop in the phone part", "phone-test-stop.ts", "const off = deps.onSigint?.(() => deps.print(", "const off = undefined as undefined | (() => void); void (() => deps.print("],
  ["token warning only when the stop went well (run)", "phone-call-test.ts", "if (warned) say(warned);", "if (warned && res.ok) say(warned);"],
  ["token warning only when the stop went well (--stop)", "phone-test-stop.ts", "if (warned) deps.print(warned);", "if (warned && res.ok) deps.print(warned);"],
  ["every lock error is another run", "phone-test-guard.ts", 'error.code === "EADDRINUSE" ? done(null) : fail(error)', "done(null)"],
  ["Metro announces itself", "phone-test-servers.ts", 'EXPO_UNSTABLE_BONJOUR: "0",', ""],
  ["Metro's last lines are not kept", "phone-test-servers.ts", "    flushLog();\n    if (!child.pid", "    if (!child.pid"],
  ["the database stays in the note though none was made", "phone-call-test.ts", "delete note.database;\n        plannedDb", "plannedDb"],
  ["the gate does not try the note", "phone-call-test.ts", "saveNote() ? undefined : NOTE_FAILED", "undefined"],
  ["a refused port stays in the note", "phone-test-steps.ts", "record.reversePorts = before;\n              saveNote();", ""],
  ["everything is stopped, also with a leftover", "phone-call-test.ts", "if (allLeftovers.length > 0 || adbCalls.open().length > 0) {", "if (false) {"],
  ["the port list names a phone by a wrong number", "phone-call-test.ts", "phone ${phone.index}` : \"a phone\"", "phone 9` : \"a phone\""],
];
const baseline = new Set();
const source = join(project, "scripts");
BREAKS.forEach(([name, file, from, to], i) => {
  // Part 0 to 3 of 4; the unbroken copy comes first in each, and its failures do not count for the others.
  if (process.argv[3] ? !name.includes(process.argv[3]) : i !== 0 && i % 4 !== half) return;
  const dir = mkdtempSync(join(here, "break-"));
  cpSync(source, join(dir, "scripts"), { recursive: true });
  cpSync(join(project, "package.json"), join(dir, "package.json"));
  for (const extra of ["tsconfig.base.json", "tsconfig.json"]) if (existsSync(join(project, extra))) cpSync(join(project, extra), join(dir, extra));
  for (const beside of ["node_modules", "apps", "infra", "packages", "services"]) symlinkSync(join(project, beside), join(dir, beside));
  const path = join(dir, "scripts", file), text = readFileSync(path, "utf8");
  if (!text.includes(from)) return void console.log(`NOT APPLIED  ${name}`);
  writeFileSync(path, text.replace(from, to));
  // Not below the copied package.json, which would make the pretend Metro a module.
  const tmp = mkdtempSync(join(here, "tmp-"));
  const res = spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", "--test-reporter=spec", "scripts/phone-test-gate.test.ts", "scripts/phone-call-test.test.ts"], {
    cwd: dir, encoding: "utf8", timeout: 40_000, killSignal: "SIGKILL",
    env: { ...process.env, TMPDIR: tmp, TSX_DISABLE_CACHE: "1", PHONE_TEST_LOCK_FILE: join(tmp, "lock"), PHONE_TEST_OWNER_FILE: join(tmp, "owner") },
  });
  const failed = [...new Set([...`${res.stdout}`.matchAll(/^\s*✖ (.+?) \(/gm)].map((m) => m[1]))].filter((l) => l !== "failing tests:" && !baseline.has(l));
  if (i === 0) failed.forEach((l) => baseline.add(l));
  console.log(`${res.signal ? "TIME IS UP " : failed.length ? "noticed    " : "NOT NOTICED"}  ${name}  ${JSON.stringify(failed.slice(0, 3)).slice(0, 220)}`);
});
