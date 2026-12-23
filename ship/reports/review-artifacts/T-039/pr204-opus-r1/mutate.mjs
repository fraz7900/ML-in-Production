// Deliberate breakages in copies of scripts/, one after another. Nothing is changed in place.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const yaarian = join(here, "../../projects/yaarian");
const base = join(here, "work", `mut-${process.pid}`);
const M = "phone-call-test.ts", P = "phone-test-phones.ts", S = "phone-test-servers.ts";
const list = [
  ["baseline", M, "", ""],
  ["foreign: exit 3 no longer skips stop", M, "if (alreadyActive) return;", ""],
  ["foreign: --stop ignores the start time", S, "isSameProcess(note.backend, deps.readProcessStartTime)", "true"],
  ["foreign: existing mapping is not noticed", P, "if (res.stdout.includes(`tcp:${port}`)) {", "if (false) {"],
  ["foreign: mapping removed even if add was refused", M, "if (added) await removeReverseMapping", "await removeReverseMapping"],
  ["foreign: --no-rebind dropped", P, '    "--no-rebind",\n', ""],
  ["order: inner clean-up only after the backend", M, "allLeftovers.push(...(await innerCleanup.runAll()));\n        }\n      },", "}\n      },"],
  ["silent: failed removal is not an error", P, "throw new Error(`Could not remove port", "void (`Could not remove port"],
  ["silent: failed force-stop is not an error", P, "throw new Error(`Could not force-stop", "void (`Could not force-stop"],
  ["silent: failed LiveKit stop is not an error", M, 'if (!res.ok) throw new Error("LiveKit stop failed");', ""],
  ["silent: note says stopped despite leftovers", M, "if (allLeftovers.length === 0) {", "if (true) {"],
  ["stop: database dropped while backend runs", S, "} else if (backendStillRunning) {", "} else if (false) {"],
  ["stop: LiveKit failure not named", S, 'leftovers.push("LiveKit: run bash scripts/phone-test-livekit.sh stop");', ""],
  ["privacy: say() no longer filters", M, "deps.print(sanitizeText(line, secrets))", "deps.print(line)"],
  ["check: port 8081 not checked", M, 'if (await deps.checkPort(8081)) return "port 8081 is already in use.";', ""],
  ["check: phone clock not checked", P, "Math.abs(phoneSec - hostSec) > MAX_CLOCK_DRIFT_SECONDS", "false"],
  ["check: /health answer ignored", P, "return res.ok;\n}\n\nexport async function prepareApp", "return true;\n}\n\nexport async function prepareApp"],
  ["Metro: without --localhost", S, '"--localhost", ', ""],
  ["Metro: without the harness variable", S, 'EXPO_PUBLIC_CALL_HARNESS: "1",', ""],
  ["LiveKit: Ctrl-C signals only bash, not the group", S, 'process.kill(-child.pid, "SIGINT")', 'process.kill(child.pid, "SIGINT")'],
];
for (const [i, [name, file, from, to]] of list.entries()) {
  const dir = join(base, String(i));
  mkdirSync(dir, { recursive: true });
  cpSync(join(yaarian, "scripts"), join(dir, "scripts"), { recursive: true });
  cpSync(join(yaarian, "package.json"), join(dir, "package.json"));
  cpSync(join(yaarian, "tsconfig.base.json"), join(dir, "tsconfig.base.json"));
  symlinkSync(join(yaarian, "node_modules"), join(dir, "node_modules"));
  const path = join(dir, "scripts", file);
  const text = readFileSync(path, "utf8");
  if (from && text.split(from).length !== 2) { console.log(`NOT APPLIED (${text.split(from).length - 1} hits): ${name}`); continue; }
  if (from) writeFileSync(path, text.replace(from, () => to));
  const r = spawnSync(join(yaarian, "node_modules/.bin/tsx"), ["--test", join(dir, "scripts", "phone-call-test.test.ts")], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  const failed = /# fail (\d+)/.exec(r.stdout)?.[1] ?? /fail (\d+)/.exec(r.stdout)?.[1];
  const syntax = /SyntaxError|TransformError/.test(r.stdout + r.stderr);
  console.log(`${r.status === 0 ? "GREEN" : "red  "} fail=${failed} ${syntax ? "SYNTAX " : ""}${name}`);
}
