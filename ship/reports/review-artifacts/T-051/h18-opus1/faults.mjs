// Planted faults, each in its own copy of the script and the table at b34ba4d16. After data/h17-review2/faults.mjs.
// Usage: node faults.mjs new | whole   `new`: every fault against the new rows alone; `whole`: some against the whole table.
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
const COMMIT = '  [[ ${revision[$1]} =~ ^[0-9a-f]{7,40}$ ]] || { why="image_without_commit: $x"; return 1; }\n';
const ASKED = '[[ $image != "$1" || -z ${2:-} ]] || why+=", tag $2"; return 2; }';
const JUDGE = "if (nameless || blind";
const FAULTS = [
  ["control, nothing planted", same, same],
  ["the script lets an image without a commit start", (s) => swap(s, COMMIT, ""), same],
  ["the script lets it start, and the judge does not mind", (s) => swap(s, COMMIT, ""), (t) => swap(t, JUDGE, "if (blind")],
  ["`status` alone calls such an image good", (s) => swap(s, 'said=0; verdict "$image" "$one" || said=$?; fi',
    'said=0; verdict "$image" "$one" || said=$?; [[ $why != image_without_commit* ]] || said=0; fi'), same],
  ["the judge does not look at the commit", same, (t) => swap(t, JUDGE, "if (blind")],
  ["the typed tag is said of whatever image could not be asked", (s) => swap(s, ASKED, '[[ -z ${2:-} ]] || why+=", tag $2"; return 2; }'), same],
  ["the script asks only whether the commit is empty, so `unknown` may start", (s) => swap(s, "=~ ^[0-9a-f]{7,40}$ ]] || { why=\"image_without", "!= \"\" ]] || { why=\"image_without"), same],
  ["the judge asks only whether the commit is empty", same, (t) => swap(t, "!/^[0-9a-f]{7,40}$/.test(s.images[x].commit)", '(s.images[x].commit === "")')],
];
const NEW_ROWS = "without a commit|typed tag is not said";
const which = process.argv[2] === "whole" ? [5, 6, 7] : FAULTS.map((_, i) => i);
mkdirSync(at("tmp"), { recursive: true });
const one = (number) => new Promise((resolve) => {
  const [title, plant, change] = FAULTS[number];
  const dir = `faults/${process.argv[2]}-${number}`;
  mkdirSync(at(dir), { recursive: true });
  const script = at(`${dir}/yaarian.sh`);
  writeFileSync(script, plant(SCRIPT));
  let table = swap(TEST, 'fileURLToPath(new URL("../infra/server/yaarian.sh", import.meta.url))', JSON.stringify(script));
  table = swap(table, 'new URL("../../../data/h6/", import.meta.url)', 'new URL("../../tmp/", import.meta.url)');
  writeFileSync(at(`${dir}/table.copy.ts`), change(table));
  const only = process.argv[2] === "whole" ? [] : [`--test-name-pattern=${NEW_ROWS}`];
  const child = spawn("node", ["--test-reporter=tap", ...only, at(`${dir}/table.copy.ts`)],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    const lines = out.split("\n").filter((l) => !/# SKIP/.test(l));
    const names = (mark) => lines.filter((l) => new RegExp(`^\\s+${mark} \\d`).test(l)).map((l) => l.trim().replace(/^(not )?ok \d+ - /, ""));
    const red = names("not ok"), green = names("ok");
    console.log(`${number}. ${title}: exit ${code}, green ${green.length}, red ${red.length}${red.map((l) => `\n     red: ${l}`).join("")}` +
      (only.length && number === 0 ? green.map((l) => `\n     green: ${l}`).join("") : ""));
    resolve();
  });
});
const queue = [...which];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));
