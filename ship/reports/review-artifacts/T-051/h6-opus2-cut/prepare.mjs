// Makes beside this file: probe.test.ts (head of the builder's table + cases.part.ts), table.test.ts (the builder's table with
// script and scratch from the environment), mutants/*.sh (one planted fault each) and set/ (the real set, own project).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const here = new URL("./", import.meta.url);
const yaarian = new URL("../../projects/yaarian/", here);
const read = (url) => readFileSync(url, "utf8");
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
  return text.replace(from, () => to);
};
const P = "yaarian-set-rev10-o-h6";

const table = read(new URL("scripts/server-command.test.ts", yaarian));
const script = read(new URL("infra/server/yaarian.sh", yaarian));

let own = swap(table, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))',
  'process.env.SCRIPT ?? fileURLToPath(new URL("../../projects/yaarian/infra/server/yaarian.sh", import.meta.url))');
own = swap(own, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("./tmp/", import.meta.url)');
writeFileSync(new URL("table.test.ts", here), own);
const head = own.slice(0, own.indexOf("// Each row: the state before"));
writeFileSync(new URL("probe.test.ts", here), head + read(new URL("cases.part.ts", here)));

const mutants = {
  "01-previous-after-ready": ['  [[ -z $ready || $ready == "$1" ]] || tag "$ready" previous\n  tag "$1" ready\n',
    '  tag "$1" ready\n  [[ -z $ready || $ready == "$1" ]] || tag "$ready" previous\n'],
  "02-mark-kept-after-success": ["  untag pending-deploy\n  untag pending-back\n}", "  untag pending-back\n}"],
  "03-no-lock-timeout": ["SET lock_timeout = '10s'; ", ""],
  "04-second-question-before-stop": ['  stop_server || fail "old_server_not_stopped: nothing new was started; see \\`server logs backend\\`"\n  ask_database locked || fail "database_not_asked: the server is stopped; see \\`server logs postgres\\` and run it again"\n',
    '  ask_database locked || fail "database_not_asked: the server is stopped; see \\`server logs postgres\\` and run it again"\n  stop_server || fail "old_server_not_stopped: nothing new was started; see \\`server logs backend\\`"\n'],
  "05-other-mark-not-removed": ['    if [[ $2 == deploy ]]; then untag pending-back; else untag pending-deploy; fi\n', ""],
  "06-running-is-healthy": [" && $c_state == running && $c_health == healthy ]]", " && $c_state == running ]]"],
  "07-containers-not-removed": ['    dk rm "$id" >/dev/null || fail "old_container_not_removed: see \\`server ps -a\\`"\n', "    :\n"],
  "08-previous-not-kept-as-evidence": ['"$live" "$ready" "$previous" "$pending_deploy"', '"$live" "$ready" "$pending_deploy"'],
  "09-back-mark-does-not-win": ["  choice=$pending_back\n  [[ -z $choice ]] || return 0\n", "  choice=\"\"\n"],
  "10-first-container-only": ["    [[ $c_state == @(running|restarting|paused) ]] && continue\n", ""],
  "11-readyz-not-asked": ["((c_restarts < max_restarts)) && answers\n", "((c_restarts < max_restarts))\n"],
  "12-way-back-does-not-ask-locked": ["  elif ! ask_database locked; then", "  elif ! ask_database; then"],
  "13-up-failure-ignored": ["--pull never backend >/dev/null || return 1", "--pull never backend >/dev/null || true"],
  "14-lock-wait-none": ["flock -w 2 9", "flock -n 9"],
  "15-lock-not-shared-by-status": ["if flock -n -s 9; then flock -u 9; else busy=yes; fi", "if flock -n -s 9; then :; else busy=yes; fi"],
  "16-new-list-not-ruled": ['  allowed "$1" "$3" || fail', '  true || fail'],
  "17-rm-with-volumes": ['dk rm "$id"', 'dk rm -v "$id"'],
  "18-only-first-refusal-named": ["  local target=$1 one image", "  local target=$1 one image; bad_limit=1; local image"],
  "19-unknown-status-ends-0": ['  if ((unknown)); then say "back would start: not known"; return 1; fi', '  if ((unknown)); then say "back would start: not known"; return 0; fi'],
  "20-clean-start-gone": ['[[ ${1:-} == --clean ]] || exec /usr/bin/env -i PATH="$PATH" HOME="${HOME:-/}" bash -- "${BASH_SOURCE[0]}" --clean "$@"\nshift\n', ""],
};
delete mutants["18-only-first-refusal-named"];
mutants["18-only-first-refusal-named"] = ['why=$(IFS=\';\'; say "${bad[*]}")', 'why=${bad[0]}'];
mkdirSync(new URL("mutants/", here), { recursive: true });
for (const [name, [from, to]] of Object.entries(mutants)) {
  writeFileSync(new URL(`mutants/${name}.sh`, here), swap(script, from, to), { mode: 0o755 });
}

mkdirSync(new URL("set/a b/", here), { recursive: true });
for (const file of ["docker-compose.yml", "docker-compose.try.yml", "init-role.sql"]) {
  writeFileSync(new URL(`set/${file}`, here), read(new URL(`infra/server/${file}`, yaarian)), { mode: 0o644 });
}
let real = swap(script, "project=yaarian-server\n", `project=${P}\n`);
real = swap(real, '-f "$dir/docker-compose.yml" "$@"', '-f "$dir/docker-compose.yml" -f "$dir/docker-compose.try.yml" "$@"');
writeFileSync(new URL("set/yaarian.sh", here), real, { mode: 0o755 });
let env = read(new URL("infra/server/server.env.example", yaarian));
env = env.replace("yaarian-server:live", `${P}:live`).replace("PG_PORT=5432", "PG_PORT=57500")
  .replace("REDIS_PORT=6379", "REDIS_PORT=57501").replace("PORT=3000", "PORT=57502").replace("PORT=3001", "PORT=57503");
let n = 0;
env = env.replace(/=<[^>]*>/g, () => `=${`onlyatry${n++}`.repeat(5)}`);
writeFileSync(new URL("set/server.env", here), env, { mode: 0o600 });
writeFileSync(new URL("set/a b/my env", here), env, { mode: 0o600 });
writeFileSync(new URL("set/short.env", here), env.replace(/^YAARIAN_DB_PASSWORD=.*\n/m, ""), { mode: 0o600 });
console.log("made", Object.keys(mutants).length, "mutants");
