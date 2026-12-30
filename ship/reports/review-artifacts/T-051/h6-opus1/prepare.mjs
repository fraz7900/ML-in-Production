// Makes, beside this file: repro.test.ts (head of the author's table + cases.part.ts), table.test.ts (the author's table
// with script and scratch from the environment), mutants/*.sh (one planted fault each) and set/ (the real set, own project).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const here = new URL("./", import.meta.url);
const yaarian = new URL("../../projects/yaarian/", here);
const read = (url) => readFileSync(url, "utf8");
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
  return text.replace(from, () => to);
};

const table = read(new URL("scripts/server-command.test.ts", yaarian));
const script = read(new URL("infra/server/yaarian.sh", yaarian));

let own = swap(table, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))',
  'process.env.SCRIPT ?? fileURLToPath(new URL("../../projects/yaarian/infra/server/yaarian.sh", import.meta.url))');
own = swap(own, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("./tmp/", import.meta.url)');
writeFileSync(new URL("table.test.ts", here), own);

let head = own.slice(0, own.indexOf("// Each row: the state before"));
// `late`: the container that runs is still starting; its migrations are committed just before it is told to stop.
head = swap(head, 'else if (step === "stop") {',
  'else if (step === "stop") { if (s.late) { s.db = [...new Set([...s.db, ...Object.keys(s.images[c.image].migrations)])]; s.late = false; }');
// `two`: what a real Compose leaves when it is cut while it replaces the container (seen on the real set). Docker
// refuses an inspect of both ids given as one argument; `stop`, `rm` and `up` of the service work on both.
head = swap(head, 'if (service !== "backend" || c) out(service); }',
  'if (service !== "backend" || c) out(service); if (service === "backend" && s.two) out("backend-two"); }');
head = swap(head, 'else if (step === "inspect") {', 'else if (step === "inspect") { if (a[1].includes("\\\\n")) process.exit(1);');
head = swap(head, 'else if (step === "up") {', 'else if (step === "rm") { s.two = false; s.container = null; }\nelse if (step === "up") { s.two = false;');
writeFileSync(new URL("repro.test.ts", here), head + read(new URL("cases.part.ts", here)));

mkdirSync(new URL("mutants/", here), { recursive: true });
const mutants = {
  "01-start-after-failed-stop": ['    fail "old_server_not_stopped: nothing new was started; see \\`server logs backend\\`"\n', '    say "old_server_not_stopped: nothing new was started"\n'],
  "02-no-look-after-stop": ["  look\n  [[ $c_state == @(none|exited|created|dead) ]]", "  return 0"],
  "03-any-back-line-is-yes": ['    [[ $line == "-- back: yes" ]] && continue', '    [[ $line == "-- back:"* ]] && continue'],
  "04-deploy-skips-migration-check": ['    line_of "$files" "$one" >/dev/null ||\n', '    line_of "$files" "$one" >/dev/null || true ||\n'],
  "05-ready-without-image-check": ['    [[ $c_image == "$1" ]] && serving && return 0', "    serving && return 0"],
  "06-running-is-ready": ["serving() { [[ $c_state == running && $c_health == healthy ]]; }", "serving() { [[ $c_state == running ]]; }"],
  "07-no-restart-limit": ["    ((c_restarts < max_restarts)) || return 1\n", ""],
  "08-lock-not-taken": ['    flock -n 9 || fail "another_is_running: a deploy or back is under way"\n', ""],
  "09-docker-stderr-shown": ['docker "$@" 2>/dev/null', 'docker "$@"'],
  "10-callers-environment-passed": ["env -i PATH=", "env PATH="],
  "11-failed-server-left-running": ['  stop_server || fail "failed_server_not_stopped: it may still be starting again; see \\`server logs backend\\`"\n', ""],
  "12-database-fault-means-empty": ['WHERE_NOT_USED', ''],
  "13-old-stop-limit-30s": ["limit=90 compose stop", "limit=30 compose stop"],
  "14-no-time-limit": ['  timeout --foreground -k 5 "$limit" env -i', "  env -i"],
  "15-live-image-not-asked-for-line": ['for image in "$c_image" "$live"; do', 'for image in "$c_image"; do'],
  "16-by-hand-not-taken-as-ready": ['    tag "$c_image" ready\n    ready=$c_image\n', "    :\n"],
  "17-no-force-recreate-no-deps": ["up -d --no-deps --force-recreate --pull never backend", "up -d backend"],
  "18-hup-not-caught": ["INT TERM HUP", "INT TERM"],
  "19-group-may-write-ok-others-read": ["8#044", "8#040"],
};
mutants["12-database-fault-means-empty"] = ['  has=$(psql_one "SELECT to_regclass(\'schema_migrations\') IS NOT NULL") || return 1', '  has=$(psql_one "SELECT to_regclass(\'schema_migrations\') IS NOT NULL") || return 0'];
for (const [name, [from, to]] of Object.entries(mutants)) {
  writeFileSync(new URL(`mutants/${name}.sh`, here), swap(script, from, to), { mode: 0o755 });
}

// The real set: only the project name differs, and the database lies in memory (docker-compose.try.yml).
mkdirSync(new URL("set/", here), { recursive: true });
for (const file of ["docker-compose.yml", "docker-compose.try.yml", "init-role.sql"]) {
  writeFileSync(new URL(`set/${file}`, here), read(new URL(`infra/server/${file}`, yaarian)), { mode: 0o644 });
}
let real = swap(script, "project=yaarian-server\n", "project=yaarian-set-rev6-o\n");
real = swap(real, '-f "$dir/docker-compose.yml" "$@"', '-f "$dir/docker-compose.yml" -f "$dir/docker-compose.try.yml" "$@"');
writeFileSync(new URL("set/yaarian.sh", here), real, { mode: 0o755 });
let env = read(new URL("infra/server/server.env.example", yaarian));
env = env.replace("yaarian-server:live", "yaarian-set-rev6-o:live").replace("PG_PORT=5432", "PG_PORT=57100")
  .replace("REDIS_PORT=6379", "REDIS_PORT=57101").replace("PORT=3000", "PORT=57102").replace("PORT=3001", "PORT=57103");
let n = 0;
env = env.replace(/=<[^>]*>/g, () => `=${`onlyatry${n++}`.repeat(5)}`);
writeFileSync(new URL("set/server.env", here), env, { mode: 0o600 });
console.log("made", Object.keys(mutants).length, "mutants");
