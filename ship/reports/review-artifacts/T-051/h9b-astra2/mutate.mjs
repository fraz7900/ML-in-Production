// Plants one fault at a time in a COPY of look.sh beside a copy of look.test.ts and says which case saw it.
// The tracked files are never touched. Usage: node mutate.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const yaarian = path.resolve(here, "../../projects/yaarian");
const good = readFileSync(path.join(yaarian, "infra/server/look.sh"), "utf8");
mkdirSync(path.join(here, "mutants"), { recursive: true });
const root = mkdtempSync(path.join(here, "mutants", "run-"));

const FAULTS = [
  ["none (control)", "", ""],
  ["addresses stay in the environment", "done <\"$1\"", "done <\"$1\"; export well_url urgent_url erasing_url"],
  ["~/.curlrc is read", "curl -q -g", "curl -g"],
  ["redirects are followed", "curl -q", "curl -q -L"],
  ["the user agent is sent", "-A '' ", ""],
  ["address on the command line", `printf 'url = "%s"\\n' "$1" | curl -q -g -s --noproxy '*' -A '' -o /dev/null -w '%{http_code}' --max-time 4 -K -`, `curl -q -g -s --noproxy '*' -A '' -o /dev/null -w '%{http_code}' --max-time 4 "$1"`],
  ["the log of all time, not ten minutes", "--since 10m ", ""],
  ["the log of one minute", "--since 10m", "--since 1m"],
  ["the log's stderr is dropped", `"$backend" 2>&1 |`, `"$backend" |`],
  ["erase check's exit code does not count", "main.js check) &&", "main.js check);"],
  ["erase check: any line may say ok", `[ "\${lines##*$'\\n'}" = "result=ok" ]`, `[[ $lines == *result=ok* ]]`],
  ["urgent: only the end of the line counts", /cmp -s - .*/, "grep -q 'result=ok$'"],
  ["urgent: exit code does not count", "urgent() {", "urgent() { set +o pipefail;"],
  ["memory limit wrong way round", "> 10#$min_memory_mb", "<= 10#$min_memory_mb"],
  ["health is not asked", `[ "$status $health" = "running healthy" ]`, `[ "$status" = "running" ]`],
  ["redis is not looked at", "for service in postgres redis backend", "for service in postgres backend"],
  ["the project setting is ignored", "project=$value", "project=yaarian-set-rev7-a-wrong"],
  ["no lock", "! flock -n 9;", "false;"],
  ["the lock waits", "flock -n 9", "flock 9"],
  ["exit 0 although the server part is not well", `wait "$server_job" && [ "$well_status" -eq 0 ]`, `wait "$server_job"; [ "$well_status" -eq 0 ]`],
  ["a service that hangs: 40 s", "--max-time 4", "--max-time 40"],
  ["no outer limit on docker logs", `timeout --foreground -k 1 5 docker logs`, `docker logs`],
  ["no outer limit on erase check", `timeout --foreground -k 1 13 docker exec`, `docker exec`],
  ["df's path unquoted", `df --output=pcent -- "$root"`, `df --output=pcent -- $root`],
  ["the log words match anywhere", `/"error":"internal"/`, `/internal/`],
  ["pipefail off", "set -uo pipefail", "set -u"],
  ["the well call before the log is read", /  log\n  say log \$\?\n  call well "\$well_url" "\$failed"/, `  call well "$well_url" "$failed"\n  log\n  say log $?`],
  ["any answer of a service counts", "[[ $code == 2?? ]]", "[[ -n $code ]]"],
];

async function run([name, from, to], number) {
  const text = from === "" ? good : good.replace(from, () => to);
  if (from !== "" && text === good) return console.log(`${name}\n    NOT PLANTED`);
  const dir = root;
  mkdirSync(path.join(dir, "infra/server"), { recursive: true });
  mkdirSync(path.join(dir, "scripts"), { recursive: true });
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}\n');
  writeFileSync(path.join(dir, "infra/server/look.sh"), text);
  copyFileSync(path.join(yaarian, "scripts/look.test.ts"), path.join(dir, "scripts/look.test.ts"));
  const began = Date.now();
  const pattern = ["all well|each thing","all well","all well","a service","all well","all well","all well","all well","each thing","each thing","each thing","each thing","each thing","all well","each thing","each thing","all well","a second look","a second look","each thing","a service","what hangs","what hangs","all well|each thing","what still","each thing","each thing","a service"][number];
  const child = spawn(process.execPath, ["--test","--test-reporter=spec","--test-name-pattern="+pattern,path.join(dir,"scripts/look.test.ts")], { cwd: dir });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  const code = await new Promise((resolve) => child.on("close", resolve));
  writeFileSync(path.join(dir, "infra/server/look.sh"), good);
  const red = [...out.matchAll(/^(?:not ok \d+ - |✖ )(.+?)(?: \([\d.]+ms\))?$/gm)].map((match) => match[1]).filter((line) => line !== "failing tests:");
  console.log(`${name}\n    exit ${code} in ${((Date.now() - began) / 1000).toFixed(0)} s: ${code === 0 ? "NOT SEEN" : [...new Set(red)].join(" | ")}`);
}

const queue = FAULTS.map((fault, number) => [fault, number]).filter(([,number])=>![20,21,22].includes(number));
await Promise.all(Array.from({ length: 1 }, async () => { for (let next; (next = queue.shift());) await run(...next); }));
