// Plants one fault at a time in a copy of yaarian.sh and runs the whole table on that copy. The repository's files are only read.
// Usage: node faults.mjs [<number> ...]     (0 = no fault)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SCRIPT = readFileSync(at("../../projects/yaarian/infra/server/yaarian.sh"), "utf8");
const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not there once: ${from}`);
  return text.replace(from, () => to);
};
const FAULTS = [
  ["none", (s) => s],
  ["the mark is set only after the old containers are gone", (s) => swap(s,
    '  for one in "${used[@]}" "$live" "$1"; do [[ -z $one ]] || mark "$one"; done\n  for one in "${containers[@]}"; do dk rm "$one" >/dev/null || fail "old_container_not_removed: see \\`status\\`"; done\n',
    '  for one in "${containers[@]}"; do dk rm "$one" >/dev/null || fail "old_container_not_removed: see \\`status\\`"; done\n  for one in "${used[@]}" "$live" "$1"; do [[ -z $one ]] || mark "$one"; done\n')],
  ["a new database (no schema_migrations yet) is a fault", (s) => swap(s, "  [[ $has == f ]] && return 0\n", "")],
  ["the way back does not ask the rule", (s) => swap(s, '{ read_marks && gather && verdict "$was"; }', "{ read_marks && gather; }")],
  ["one call may outlast what is left of the 60 s", (s) => swap(s, "((deadline == 0 || deadline - SECONDS >= seconds)) || seconds=$((deadline - SECONDS))", ":")],
  ["images of containers do not count", (s) => swap(s, '"${started[@]}" "$live" "${images[@]}"', '"${started[@]}" "$live"')],
  ["a database that cannot be asked after the stop counts as unchanged", (s) => swap(s,
    '  ask_database locked || fail "database_not_asked: the server is left stopped; see \\`server logs postgres\\` and run it again"\n', "  ask_database locked || true\n")],
  ["a paused container counts as stopped", (s) => swap(s, "[[ $c_state != @(running|restarting|paused) ]]", "[[ $c_state != @(running|restarting) ]]")],
  ["the settings check of the image is gone", (s) => swap(s, `elif [[ $'\\n'$out$'\\n' != *$'\\n'"$project:live"$'\\n'* ]]; then`, "elif false; then")],
  ["the first image's `yes` hides another image's `no` (1034, 1155)", (s) => swap(s, `[[ $text != "-- back: yes" ]] || continue`, `[[ $text != "-- back: yes" ]] || break`)],
  ["the locked question is asked without the lock on the way back", (s) => swap(s, "    if ! ask_database locked; then", "    if ! ask_database; then")],
  // Controls for walk.mjs, not run against the table.
  ["the target gets no mark", (s) => swap(s, 'for one in "${used[@]}" "$live" "$1"; do', 'for one in "${used[@]}" "$live"; do')],
  ["changed files are not compared", (s) => swap(s, `[[ \${sum["$image $one"]-\${sum["$1 $one"]}} == "\${sum["$1 $one"]}" ]] && continue`, "continue")],
  ["no mark at all but :live", (s) => swap(s, 'for one in "${used[@]}" "$live" "$1"; do [[ -z $one ]] || mark "$one"; done', ":")],
];
if (process.argv[2] === "write") {
  for (const [n, [, plant]] of FAULTS.entries()) { mkdirSync(at(`faults/${n}`), { recursive: true }); writeFileSync(at(`faults/${n}/yaarian.sh`), plant(SCRIPT)); }
  process.exit(0);
}

mkdirSync(at("tmp"), { recursive: true });
let table = swap(TEST, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', "process.env.SCRIPT!");
table = swap(table, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("tmp/", import.meta.url)');
writeFileSync(at("table.copy.ts"), table);
const wanted = process.argv.slice(2).map(Number);
for (const [n, [title, plant]] of FAULTS.entries()) {
  if (wanted.length && !wanted.includes(n)) continue;
  mkdirSync(at(`faults/${n}`), { recursive: true });
  writeFileSync(at(`faults/${n}/yaarian.sh`), plant(SCRIPT));
  const since = Date.now();
  const r = spawnSync("node", ["--test-reporter=tap", at("table.copy.ts")], { encoding: "utf8", maxBuffer: 1e8,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, SCRIPT: at(`faults/${n}/yaarian.sh`) } });
  const red = r.stdout.split("\n").filter((l) => /^\s*not ok /.test(l)).map((l) => l.trim().replace(/^not ok \d+ - /, ""));
  console.log(`${n}. ${title}: exit ${r.status}, ${((Date.now() - since) / 1000).toFixed(0)} s, red ${red.length}${red.length ? "\n     " + red.join("\n     ") : ""}`);
  if (n === 0 && r.status) console.log(r.stdout.slice(-3000), r.stderr.slice(-2000));
}
