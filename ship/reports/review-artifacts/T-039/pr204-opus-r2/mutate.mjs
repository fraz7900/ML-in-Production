// Deliberate breakages in copies of scripts/. Nothing is changed in place. Usage: mutate.mjs <part 0|1>
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const part = Number(process.argv[2]);
const yaarian = join(here, "../../projects/yaarian");
const base = join(here, "work", `mut-${process.pid}`);
const M = "phone-call-test.ts", P = "phone-test-phones.ts", S = "phone-test-servers.ts", T = "phone-test-stop.ts", D = "phone-call-test-deps.ts", G = "phone-call-test-messages.ts";
const list = [
  ["baseline", M, "", ""],
  // the 14 of round 1 that stayed green, adapted
  ["r1 existing mapping is not noticed", P, "if (res.stdout.includes(`tcp:${port}`)) {", "if (false) {"],
  ["r1 mapping removed although the add was refused", M, "if (hasReverseMapping(mappings, phonePort, hostPort)) {", "if (true) {"],
  ["r1 failed removal is not an error", P, "throw new Error(`Could not remove port", "void (`Could not remove port"],
  ["r1 failed force-stop is not an error", P, "throw new Error(`Could not force-stop", "void (`Could not force-stop"],
  ["r1 failed LiveKit stop is not an error", M, 'if (!res.ok) throw new Error("LiveKit stop failed");', ""],
  ["r1 --stop drops the database while the backend runs", T, "} else if (backendStillRunning) {", "} else if (false) {"],
  ["r1 --stop does not name LiveKit", T, 'leftovers.push("LiveKit: start Docker if it is stopped, then run: bash scripts/phone-test-livekit.sh stop");', ""],
  ["r1 say() no longer filters", M, "deps.print(sanitizeText(line, secrets))", "deps.print(line)"],
  ["r1 port 8081 not checked", M, 'if (await deps.checkPort(8081)) return "port 8081 is already in use.";', ""],
  ["r1 phone clock not checked", P, "Math.abs(phoneSec - hostSec) > MAX_CLOCK_DRIFT_SECONDS", "false"],
  ["r1 /health answer ignored", P, "return res.ok;\n}\n\nexport async function prepareApp", "return true;\n}\n\nexport async function prepareApp"],
  ["r1 Metro without --localhost", S, '"--localhost", ', ""],
  ["r1 Metro without the harness variable", S, 'EXPO_PUBLIC_CALL_HARNESS: "1",', ""],
  ["r1 Ctrl-C reaches only bash", S, "process.kill(-pid, signal);", "process.kill(pid, signal);"],
  // new protections of this pass
  ["n adb not in its own group", D, "      detached: true,\n", ""],
  ["n adb time limit does not end the call", D, 'try { process.kill(-child.pid, "SIGTERM"); } catch { /* already exited */ }', ""],
  ["n --stop: start time not compared before SIGTERM", T, "  if (!isSameProcess(record, deps.readProcessStartTime)) {\n    deps.print(`Stop ${label} ... skipped", "  if (false) {\n    deps.print(`Stop ${label} ... skipped"],
  ["n --stop: start time not compared before SIGKILL", T, "  if (!isSameProcess(record, deps.readProcessStartTime)) {\n    deps.print(`Stop ${label} ... done`);", "  if (false) {\n    deps.print(`Stop ${label} ... done`);"],
  ["n --stop: no SIGKILL", T, 'deps.killProcess(record.pid, "SIGKILL");', ""],
  ["n --stop: live run is not noticed", T, "if (note.runner && isSameProcess(note.runner, deps.readProcessStartTime)) {", "if (false) {"],
  ["n --stop: failed force-stop not named", T, "if (!stopRes.ok) {", "if (false) {"],
  ["n --stop: failed removal not named", T, "if (!rmRes.ok) {", "if (false) {"],
  ["n --stop: unreadable list not named", T, "if (mappings === null) {", "if (mappings === null) { continue;"],
  ["n --stop: adb silent not named", T, "if (serials === null) {", "if (serials === null) { return;"],
  ["n exit 3 keeps LiveKit in the note", M, "note.livekitStarted = false;", ""],
  ["n note failure does not stop step 2", M, 'if (!saveNote()) return "could not write the run note before starting LiveKit.";', "saveNote();"],
  ["n port noted only after the add", M, "record.reversePorts.push({ phonePort, hostPort });", ""],
  ["n app not noted", M, "record.appOpened = true;", ""],
  ["n Metro pid not noted early", S, "options.onProcessStarted?.(child.pid);", ""],
  ["n Metro log not written on failure", S, "writeFilteredMetroLog(outputTail, secrets, logPath);", ""],
  ["n serial in the note instead of the fingerprint", P, '.digest("hex").slice(0, 16)', '.digest("hex").slice(0, 16).replace(/^.*$/, () => Buffer.from(serial).toString("hex").slice(0, 16))'],
  ["n fingerprint without the salt", P, "update(`${salt}${serial}`)", "update(serial)"],
  ["n step 3 cause not named", G, 'if (message.includes("/health never became ready")) {', "if (false) {"],
];
for (const [i, [name, file, from, to]] of list.entries()) {
  if (i % 2 !== part) continue;
  const dir = join(base, String(i));
  mkdirSync(dir, { recursive: true });
  cpSync(join(yaarian, "scripts"), join(dir, "scripts"), { recursive: true });
  for (const f of ["package.json", "tsconfig.base.json"]) cpSync(join(yaarian, f), join(dir, f));
  symlinkSync(join(yaarian, "node_modules"), join(dir, "node_modules"));
  mkdirSync(join(dir, "apps", "mobile"), { recursive: true });
  const path = join(dir, "scripts", file);
  const text = readFileSync(path, "utf8");
  const hits = from ? text.split(from).length - 1 : 1;
  if (hits !== 1) { console.log(`NOT APPLIED (${hits} hits): ${name}`); continue; }
  if (from) writeFileSync(path, text.replace(from, () => to));
  const r = spawnSync(join(yaarian, "node_modules/.bin/tsx"), ["--test", join(dir, "scripts", "phone-call-test.test.ts")], { cwd: dir, encoding: "utf8", timeout: 20_000, killSignal: "SIGTERM" });
  const failed = /fail (\d+)/.exec(r.stdout)?.[1];
  const names = [...new Set([...r.stdout.matchAll(/✖ (.{0,60})/g)].map((m) => m[1]))].slice(0, 2).join(" / ");
  const syntax = /SyntaxError|TransformError/.test(r.stdout + r.stderr);
  console.log(`${r.status === 0 ? "GREEN" : "red  "} fail=${failed ?? (r.error ? "TIMEOUT" : "?")} ${syntax ? "SYNTAX " : ""}${name}${r.status === 0 ? "" : `   [${names}]`}`);
}
