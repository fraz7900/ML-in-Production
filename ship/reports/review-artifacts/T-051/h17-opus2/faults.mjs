// Planted faults, each in its own copy, each against the whole table of b7643a0be. After faults.mjs of round 1 (h17-opus1).
// Usage: node faults.mjs 0 1 2 3   (then 4 5 6 7); 0 is the control without a fault.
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
const same = (text) => text;
const ASKED = '[[ $image != "$1" || -z ${2:-} ]] || why+=", tag $2"; return 2; }';
// [title, change of the script, change of the test]
const FAULTS = [
  ["control, nothing planted", same, same],
  ["own: the typed tag is said of whatever image could not be asked", (s) => swap(s, ASKED, '[[ -z ${2:-} ]] || why+=", tag $2"; return 2; }'), same],
  ["1424: the changed line as in round 1", (s) => swap(s, ASKED, "return 2; }"), same],
  ["1421: removeByHand takes every container, as the old step did", same,
    (t) => swap(t, "containers: containers.filter((one: { image: string }) => one.image !== id(name))", "containers: containers.slice(0, 0)")],
  ["1423: the judge looks only at the image that starts", same, (t) => swap(t, "[x, ...counting].some((c) => s.images[c].unreadable)", "[x].some((c) => s.images[c].unreadable)")],
  ["1423: the judge looks only at the counting images", same, (t) => swap(t, "[x, ...counting].some((c) => s.images[c].unreadable)", "counting.some((c) => s.images[c].unreadable)")],
  ["own: the server's stopped containers do not count", (s) => swap(s, 'for image in "${started[@]}" "$live" "${used[@]}"; do', 'for image in "${started[@]}" "$live"; do'), same],
  ["own: an image without a commit may start", (s) => swap(s, '  [[ ${revision[$1]} =~ ^[0-9a-f]{7,40}$ ]] || { why="image_without_commit: $x"; return 1; }\n', ""), same],
];
mkdirSync(at("tmp"), { recursive: true });
await Promise.all(process.argv.slice(2).map((number) => new Promise((resolve) => {
  const [title, plant, change] = FAULTS[Number(number)];
  mkdirSync(at(`faults/${number}`), { recursive: true });
  const script = at(`faults/${number}/yaarian.sh`);
  writeFileSync(script, plant(SCRIPT));
  let table = swap(TEST, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', JSON.stringify(script));
  table = swap(table, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("../../tmp/", import.meta.url)');
  writeFileSync(at(`faults/${number}/table.copy.ts`), change(table));
  const since = Date.now();
  const child = spawn("node", ["--test-reporter=tap", at(`faults/${number}/table.copy.ts`)],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME }, stdio: ["ignore", "pipe", "pipe"] });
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
