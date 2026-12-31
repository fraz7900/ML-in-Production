// Four faults of my own, each in its own copy of the script, each against the whole table; four tables side by side.
// Usage: node faults.mjs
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
const FAULTS = [
  ["a started mark that Docker refused is passed over", (s) => swap(s, 'mark() { tag "$1" "started-${1:7:12}"; }',
    'mark() { dk tag "$1" "$project:started-${1:7:12}" >/dev/null || true; }')],
  ["a failed new server that still runs after its stop is not noticed", (s) => swap(s,
    '[[ $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped',
    '[[ $1 == failed || $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped')],
  ["the running server's name could not be asked, and status does not count that", (s) => swap(s,
    'ask_name "$c_image" || unknown=1', 'ask_name "$c_image" || true')],
  ["status does not wait for the lock of a start that was cut off", (s) => swap(s,
    '  [[ $c_state == @(running|restarting|paused) ]] || lock=', '  [[ $command == status || $c_state == @(running|restarting|paused) ]] || lock=')],
];
mkdirSync(at("tmp"), { recursive: true });
let table = swap(TEST, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', "process.env.SCRIPT!");
table = swap(table, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("tmp/", import.meta.url)');
writeFileSync(at("table.copy.ts"), table);
await Promise.all(FAULTS.map(([title, plant], i) => new Promise((resolve) => {
  mkdirSync(at(`faults/${i + 1}`), { recursive: true });
  const script = at(`faults/${i + 1}/yaarian.sh`);
  writeFileSync(script, plant(SCRIPT));
  const since = Date.now();
  const child = spawn("node", ["--test-reporter=tap", at("table.copy.ts")],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME, SCRIPT: script }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    const red = out.split("\n").filter((l) => /^\s*not ok /.test(l)).map((l) => l.trim().replace(/^not ok \d+ - /, ""));
    const ok = out.split("\n").filter((l) => /^\s*ok /.test(l)).length;
    console.log(`${i + 1}. ${title}: exit ${code}, ${((Date.now() - since) / 1000).toFixed(0)} s, green ${ok}, red ${red.length}${red.map((l) => `\n     ${l}`).join("")}`);
    resolve();
  });
})));
