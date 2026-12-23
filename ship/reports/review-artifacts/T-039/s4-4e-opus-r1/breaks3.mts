// S4.4e/S4.4c review: each breakage is made in a COPY; phone-test-more.test.ts runs on it, and if that stays green the older files too.
//   node --import .../tsx/dist/loader.mjs data/s4-4e-opus-r1/breaks3.mts <0|1>
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const yaarian = join(here, "../../projects/yaarian");
type Change = [file: string, from: string | RegExp, to: string];
const SH = "phone-test-livekit.sh"; const SRV = "phone-test-servers.ts"; const FIL = "phone-test-filter.ts"; const RUN = "phone-call-test.ts";
const STOP = "phone-test-stop.ts"; const DEPS = "phone-call-test-deps.ts"; const PH = "phone-test-phones.ts"; const GUARD = "phone-test-guard.ts";
const look = `  cid="$(find_running)"\n  if [[ -n "\${cid}" ]]; then\n    echo "Already`;
const list: Array<[string, Change[]]> = [
  ["unchanged", []],
  ["owner not compared", [[SH, `"\${owner:-}" != "$1" || `, ""]]],
  ["note cleared before the look", [[SH, look, `  rm -f "\${OWNER_FILE}"\n${look}`]]],
  ["mapping removed after a refused add without looking whose", [[RUN, "if (hasReverseMapping(mappings, phonePort, hostPort)) {", "if (mappings) {"]]],
  ["failed LiveKit stop does not fail the run", [[RUN, `throw new Error("LiveKit stop failed");`, "return;"]]],
  ["--stop: failed force-stop not said", [[STOP, "if (!stopRes.ok) {", "if (stopRes.code === 99) {"]]],
  ["--stop: unreadable list not said", [[STOP, /leftovers\.push\(`Phone ports: could not read[^\n]*\n/, "\n"]]],
  ["--stop: failed removal not said", [[STOP, "if (!rmRes.ok) {", "if (rmRes.code === 99) {"]]],
  ["ports noted only after the add", [[RUN, "record.reversePorts.push({ phonePort, hostPort });", ""], [RUN, "if (!added) {\n                      uncertain", "record.reversePorts.push({ phonePort, hostPort });\n                    if (!added) {\n                      uncertain"]]],
  ["opened app not noted", [[RUN, "record.appOpened = true;", ""]]],
  ["Metro's number not reported early", [[SRV, "options.onProcessStarted?.(child.pid);", ""]]],
  ["Metro's log not written when it dies", [[SRV, "if (exitedEarly) {\n      flushLog();", "if (exitedEarly) {"]]],
  ["adb not in its own group", [[DEPS, "detached: true,", "detached: false,"]]],
  ["adb limit ends only adb, not its children", [[DEPS, `process.kill(-child.pid, "SIGTERM")`, `process.kill(child.pid, "SIGTERM")`]]],
  ["end of the wait not noticed", [[SRV, `if (text.includes("LiveKit start has finished.")) waiting = false;`, ""]]],
  ["mark without the salt", [[PH, "update(`${salt}${serial}`)", "update(serial)"]]],
  ["salt is a constant", [[RUN, `note.phoneSalt = randomBytes(16).toString("hex")`, `note.phoneSalt = "0".repeat(32)`]]],
  ["mark holds the serial (as hex, cut to 16)", [[PH, /return createHash\("sha256"\)[^\n]*/, `return createHash("sha256").update(salt).digest("hex").slice(0, 4) + Buffer.from(serial).toString("hex").slice(0, 12);`]]],
  ["mark is the plain serial with some salt", [[PH, /return createHash\("sha256"\)[^\n]*/, "return `${salt.slice(0, 4)}${serial}`;"]]],
  ["say() does not filter", [[RUN, "deps.print(sanitizeText(line, secrets))", "deps.print(line)"]]],
  ["token warning as it is", [[FIL, /return `WARNING: the saved LiveKit log[^\n]*/, "return found.input;"]]],
  ["clean-up hides the cause", [[RUN, "const why = problem ? `${problem.line}. ${problem.wayOut}` : ", "const why = "]]],
  ["--stop hides the cause", [[STOP, "liveKitProblem(res) ?? {", "{"]]],
  // From the list of 927, not named in the text
  ["exit code 3 leaves LiveKit in the note", [[RUN, "note.livekitStarted = false;\n", "\n"]]],
  ["start time not compared before SIGKILL", [[STOP, /if \(!isSameProcess\(record, deps\.readProcessStartTime\)\) \{\n    deps\.print\(`Stop \$\{label\} \.\.\. done`\);\n    return "stopped";\n  \}\n/, ""]]],
  ["a failed note write does not stop step 2", [[RUN, "if (!saveNote()) {", "if (!saveNote() && noteWritten) {"]]],
  ["--stop: silent adb not said", [[STOP, /leftovers\.push\(`Phones: could not list[^\n]*\n/, "\n"]]],
  // S4.4e
  ["old note: LiveKit is stopped without an owner", [[STOP, "if (note.livekitStarted && !note.livekitOwner) {", "if (false as boolean) {"]]],
  ["clean-up does not say that a LiveKit was left", [[RUN, "if (notOurs) say(notOurs);", ""]]],
  ["--stop does not say that a LiveKit was left", [[STOP, "if (notOurs) deps.print(notOurs);", ""]]],
  ["docker rm -f", [[FIL, "docker rm ${id}", "docker rm -f ${id}"]]],
  ["by-hand command wrong", [[GUARD, "phone-test-livekit.sh stop\"", "phone-test-livekit.sh check\""]]],
];
const half = Number(process.argv[2] ?? 0);
const NEW_TESTS = 13;

async function runTests(dir: string, files: string[]): Promise<{ red: string[]; ran: number; out: string }> {
  const child = spawn(process.execPath, ["--import", join(yaarian, "node_modules/tsx/dist/loader.mjs"), "--test", "--test-reporter=tap", "--test-timeout=15000", ...files.map((f) => join(dir, "scripts", f))], { cwd: dir, stdio: ["ignore", "pipe", "pipe"], timeout: 40_000 });
  let out = ""; child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { out += c; });
  await new Promise((r) => child.once("close", r));
  const red = [...out.matchAll(/^\s*not ok \d+ - (.*)\n(?:.*\n){0,12}?\s*error: (?:\|-\n\s*)?(.*)/gm)].filter((m) => !/test\.ts$/.test(m[1]!) && !/subtests? failed/.test(m[2]!)).map((m) => `${m[1]} <- ${m[2]!.slice(0, 110)}`);
  return { red, ran: Number(/^# tests (\d+)/m.exec(out)?.[1] ?? 0), out };
}

for (const [i, [name, changes]] of list.entries()) {
  if (i % 2 !== half) continue;
  const dir = join(here, "work", `b3-${i}-${process.pid}`);
  mkdirSync(join(dir, "apps/mobile"), { recursive: true });
  for (const d of ["scripts", "infra", "package.json", "tsconfig.base.json"]) cpSync(join(yaarian, d), join(dir, d), { recursive: true });
  for (const d of ["node_modules", "services", "packages"]) symlinkSync(join(yaarian, d), join(dir, d));
  let applied = true;
  for (const [file, from, to] of changes) {
    const p = join(dir, "scripts", file); const text = readFileSync(p, "utf8"); const next = text.replace(from, () => to);
    if (next === text) applied = false;
    writeFileSync(p, next);
  }
  if (!applied) { console.log(`NOT APPLIED  ${name}`); continue; }
  const more = await runTests(dir, ["phone-test-more.test.ts"]);
  if (more.ran !== NEW_TESTS) { console.log(`NO RESULT (${more.ran} tests) ${name}: ${more.out.slice(0, 300)}`); continue; }
  if (more.red.length || i === 0) { console.log(`${more.red.length ? "RED  " : "GREEN"} ${name}: ${more.red.join(" ## ")}`); continue; }
  const old = await runTests(dir, ["phone-call-test.test.ts", "phone-test-gaps.test.ts", "phone-test-before-phones.test.ts"]);
  console.log(`${old.red.length ? "red in older files" : "GREEN EVERYWHERE  "} ${name} (${old.ran} tests): ${old.red.slice(0, 2).join(" ## ")}`);
}
