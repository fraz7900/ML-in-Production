// S4.4b review r1x: samples of breakages. Each runs phone-test-gaps.test.ts on a changed COPY inside this folder.
// Usage, from the root of the work folder: node --import .../tsx/dist/loader.mjs data/s4-4b-opus-r1x/breaks.mts <0|1>  (half of the list)
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const yaarian = join(here, "../../projects/yaarian");
type Change = [file: string, from: string, to: string];
const SH = "phone-test-livekit.sh"; const SRV = "phone-test-servers.ts"; const FIL = "phone-test-filter.ts"; const RUN = "phone-call-test.ts"; const STOP = "phone-test-stop.ts";
const list: Array<[string, Change[]]> = [
  ["unchanged", []],
  ["container id not compared", [[SH, ` || "\${owned:-}" != "\${cid}"`, ""]]],
  ["owner not compared (same container, other run)", [[SH, `"\${owner:-}" != "$1" || `, ""]]],
  ["Ctrl-C always ends the stop", [[SRV, `if (cmd === "start" || waiting) stopGroup`, `stopGroup`]]],
  ["start by hand does not clear the note", [[SH, `  rm -f "\${OWNER_FILE}" 2>/dev/null ||`, `  [[ -z "\${1:-}" ]] || rm -f "\${OWNER_FILE}" 2>/dev/null ||`]]],
  ["compose up does not inherit the lock", [[SH, `--wait --wait-timeout 60 "\${SERVICE_NAME}"`, `--wait --wait-timeout 60 "\${SERVICE_NAME}" 9>&-`]]],
  ["note cleared before looking for a running LiveKit", [[SH, `  cid="$(find_running)"\n  if [[ -n "\${cid}" ]]; then\n    echo "Already`, `  rm -f "\${OWNER_FILE}"\n  cid="$(find_running)"\n  if [[ -n "\${cid}" ]]; then\n    echo "Already`]]],
  ["end of the wait is not noticed", [[SRV, `waiting = false;\n    });`, `void 0;\n    });`]]],
  ["a press before the wait does not count", [[SRV, `if (signal?.aborted) stopGroup("SIGINT");`, ""]]],
  ["serials only in the exact case", [[FIL, `"\\\\$&"), "gi")`, `"\\\\$&"), "g")`]]],
  ["Metro file uses the weak filter", [[SRV, `filterLogLine(line, secrets)`, `sanitizeText(line, secrets)`], [SRV, `import { filterLogLine }`, `import { sanitizeText }`]]],
  ["unknown ERROR line is shown as it is", [[FIL, `  return null;\n}\n\nexport function liveKitTokenWarning`, `  return errors ? { line: errors, wayOut: "" } : null;\n}\n\nexport function liveKitTokenWarning`]]],
  ["token warning is shown as it is", [[FIL, "return `WARNING: the saved LiveKit log in data/ holds ${found[1] ?? \"some\"} line(s) with a token; do not share it.`;", "return found[0];"]]],
  ["clean-up of a run hides the cause", [[RUN, "const why = problem ? `${problem.line}. ${problem.wayOut}` : ", "const why = "]]],
  ["--stop hides the cause", [[STOP, `liveKitProblem(res) ?? {`, `{`]]],
  ["note readable for everybody", [[SH, `(umask 077 && printf`, `(umask 022 && printf`]]],
];
list.length = 0;
list.push(
  ["the start claims before it looks", [[SH, `  cid="$(find_running)"\n  if [[ -n "\${cid}" ]]; then\n    echo "Already`, `  printf '%s x' "\${1:-}" > "\${OWNER_FILE}"\n  cid="$(find_running)"\n  if [[ -n "\${cid}" ]]; then\n    echo "Already`]]],
  ["the guard counts for the process only", [["phone-test-guard.ts", "yaarian-phone-test-${folder}", "yaarian-phone-test-${folder}-${process.pid}"]]],
);
const half = Number(process.argv[2] ?? 0);
for (const [i, [name, changes]] of list.entries()) {
  if (i % 2 !== half) continue;
  const dir = join(here, "work", `break-${i}-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  cpSync(join(yaarian, "scripts"), join(dir, "scripts"), { recursive: true });
  cpSync(join(yaarian, "infra"), join(dir, "infra"), { recursive: true });
  for (const f of ["package.json", "tsconfig.base.json"]) if (existsSync(join(yaarian, f))) cpSync(join(yaarian, f), join(dir, f));
  symlinkSync(join(yaarian, "node_modules"), join(dir, "node_modules"));
  let applied = true;
  for (const [file, from, to] of changes) {
    const p = join(dir, "scripts", file); const text = readFileSync(p, "utf8");
    if (!text.includes(from)) applied = false;
    writeFileSync(p, text.replace(from, () => to));
  }
  if (!applied) { console.log(`NOT APPLIED  ${name}`); continue; }
  const child = spawn(join(yaarian, "node_modules/.bin/tsx"), ["--test", "--test-reporter=tap", join(dir, "scripts/phone-test-gaps.test.ts")], { cwd: dir, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
  let out = ""; child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { out += c; });
  await new Promise((r) => child.once("close", r));
  const red = [...out.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]!).filter((t) => !/test\.ts$/.test(t));
  const ran = Number(/^# tests (\d+)/m.exec(out)?.[1] ?? 0);
  if (ran < 19) { console.log(`NO RESULT (${ran} tests ran) ${name}: ${out.slice(0, 200)}`); continue; }
  console.log(`${red.length ? "RED  " : "GREEN"} ${name}${red.length ? `: ${red.at(0)}` : ""}`);
}
