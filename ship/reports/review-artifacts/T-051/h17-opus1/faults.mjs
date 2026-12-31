// Planted faults, each in its own copy of the script, each against the whole table of this head; four tables side by side.
// 1 to 4 are those of F-T-051-1375, 5 to 8 are my own. Usage: node faults.mjs 1 2 3 4   (then 5 6 7 8)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SCRIPT = readFileSync(at("../../projects/yaarian/infra/server/yaarian.sh"), "utf8");
const TEST = readFileSync(at("../../projects/yaarian/scripts/server-command.test.ts"), "utf8");
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not there once: ${from}`);
  return text.replace(from, () => to);
};
const LINE = 'load "$image" || { [[ $image == "$1" ]] || x=$(called "$image"); why="image_not_read: $x"; return 2; }';
const FAULTS = [
  ["1375-1 a started mark that Docker refused is passed over", (s) => swap(s, 'mark() { tag "$1" "started-${1:7:12}"; }',
    'mark() { dk tag "$1" "$project:started-${1:7:12}" >/dev/null || true; }')],
  ["1375-2 a failed new server that still runs after its stop is not noticed", (s) => swap(s,
    '[[ $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped',
    '[[ $1 == failed || $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped')],
  ["1375-3 the running server's name could not be asked, and status does not count that", (s) => swap(s,
    'ask_name "$c_image" || unknown=1', 'ask_name "$c_image" || true')],
  ["1375-4 status does not wait for the lock of a start that was cut off", (s) => swap(s,
    '  [[ $c_state == @(running|restarting|paused) ]] || lock=', '  [[ $command == status || $c_state == @(running|restarting|paused) ]] || lock=')],
  ["own: the changed line as it is on main (1282)", (s) => swap(s, LINE,
    'load "$image" || { why="image_not_read: $(called "$image")"; return 2; }')],
  ["own: every image that cannot be read is called by the typed name", (s) => swap(s, LINE,
    'load "$image" || { why="image_not_read: $x"; return 2; }')],
  ["own: an image that cannot be read is skipped when it is not the target", (s) => swap(s, LINE,
    'load "$image" || { [[ $image == "$1" ]] || continue; why="image_not_read: $x"; return 2; }')],
  ["own: `:live` does not count", (s) => swap(s, 'for image in "${started[@]}" "$live" "${used[@]}"; do',
    'for image in "${started[@]}" "${used[@]}"; do')],
];
mkdirSync(at("tmp"), { recursive: true });
let table = swap(TEST, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', "process.env.SCRIPT!");
table = swap(table, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("tmp/", import.meta.url)');
writeFileSync(at("table.copy.ts"), table);
await Promise.all(process.argv.slice(2).map((number) => new Promise((resolve) => {
  const [title, plant] = FAULTS[Number(number) - 1];
  mkdirSync(at(`faults/${number}`), { recursive: true });
  const script = at(`faults/${number}/yaarian.sh`);
  writeFileSync(script, plant(SCRIPT));
  const since = Date.now();
  const child = spawn("node", ["--test-reporter=tap", at("table.copy.ts")],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME, SCRIPT: script }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    const lines = out.split("\n");
    const red = lines.filter((l) => /^\s*not ok /.test(l)).map((l) => l.trim().replace(/^not ok \d+ - /, ""));
    const green = lines.filter((l) => /^\s*ok /.test(l)).length;
    console.log(`${number}. ${title}: exit ${code}, ${((Date.now() - since) / 1000).toFixed(0)} s, green ${green}, red ${red.length}${red.map((l) => `\n     ${l}`).join("")}`);
    resolve();
  });
})));
