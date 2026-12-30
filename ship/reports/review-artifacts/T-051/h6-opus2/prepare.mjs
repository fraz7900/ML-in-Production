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
// Four copies may share the calls of a long row: SHARD is 0 to 3, or empty for all of them.
const sharded = swap(own, "      for (let n = 1; n <= calls; n++) {\n",
  "      for (let n = 1; n <= calls; n++) {\n        if (process.env.SHARD && n % 4 !== Number(process.env.SHARD)) continue;\n");
writeFileSync(new URL("table.test.ts", here), sharded);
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
  // Added by this review.
  "21-status-forgets-previous": ['    [[ -z $ready || $ready == "$live" ]] || previous=$ready\n', ""],
  "22-status-turns-round": ['{ [[ -n $was && $was == "$ready" ]] && serves "$was"; }', "false"],
  "23-back-turns-round": ['  if [[ -n $was && $was == "$ready" ]] && serves "$was"; then already "$was"; return 0; fi\n', ""],
  "24-both-marks-back-counts": ['  [[ -z $pending_deploy ]] || pending_back=""\n', '  [[ -z $pending_back ]] || pending_deploy=""\n'],
  "25-already-leaves-live": ['  [[ $live == "$1" ]] || tag "$1" live\n', ""],
  "26-carriage-return-kept": ["  line=${line%$'\\r'}\n", ""],
  "27-paused-is-stopped": ["[[ $c_state == @(none|exited|created|dead) ]]", "[[ $c_state != running ]]"],
  "28-kept-container-not-asked": ['"${all_images[@]}" "$live"', '"$live"'],
  "29-no-take-over": ['  if unsettled; then in_service "$live"; read_tags; fi\n  if serves "$target"', '  if serves "$target"'],
  "30-deploy-does-not-compare": ['[[ $sum == "$mine" ]] || {', 'true || {'],
  "31-way-back-not-ruled": ['  elif ! allowed "$choice" back; then', '  elif false; then'],
};
delete mutants["18-only-first-refusal-named"];
mutants["18-only-first-refusal-named"] = ['why=$(IFS=\';\'; say "${bad[*]}")', 'why=${bad[0]}'];
mkdirSync(new URL("mutants/", here), { recursive: true });
for (const [name, [from, to]] of Object.entries(mutants)) {
  writeFileSync(new URL(`mutants/${name}.sh`, here), swap(script, from, to), { mode: 0o755 });
}

console.log("made", Object.keys(mutants).length, "mutants");
