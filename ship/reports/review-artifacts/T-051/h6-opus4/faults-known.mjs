// Not of my choice: the four faults of 1280 and the one of 1307, each only against the rows that are to hold them.
// Usage: node faults-known.mjs      (needs table.copy.ts, which faults.mjs writes)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const SCRIPT = readFileSync(at("../../projects/yaarian/infra/server/yaarian.sh"), "utf8");
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not there once: ${from}`);
  return text.replace(from, () => to);
};
const MARKS = '  for one in "${used[@]}" "$live" "$1"; do [[ -z $one ]] || mark "$one"; done\n';
const FAULTS = [
  ["none", (s) => s, "a cut at|two started images disagree|a new machine|the stop gets 90 s|deploy without a migration"],
  ["1280 the marks are set after docker rm", (s) => swap(swap(s, MARKS, ""), '  tag "$1" live\n  limit=60', `${MARKS}  tag "$1" live\n  limit=60`), "a cut at"],
  ["1280 a new database is a fault", (s) => swap(s, "  [[ $has == f ]] && return 0\n", ""), "a new machine"],
  ["1280 one call may outlast the wait", (s) => swap(s,
    "((deadline == 0 || deadline - SECONDS >= seconds)) || seconds=$((deadline - SECONDS))", ":"), "the stop gets 90 s"],
  ["1280 one yes hides another no", (s) => swap(s, '[[ $text != "-- back: yes" ]] || continue', '[[ $text != "-- back: yes" ]] || break'),
    "two started images disagree"],
  ["1307 deploy starts what only back may", (s) => swap(s, "[[ $2 == back ]] ||", "true ||"), "deploy without a migration"],
];
const run = ([title, plant, rows], i) => new Promise((resolve) => {
  mkdirSync(at(`faults/known-${i}`), { recursive: true });
  const script = at(`faults/known-${i}/yaarian.sh`);
  writeFileSync(script, plant(SCRIPT));
  const child = spawn("node", ["--test-reporter=tap", `--test-name-pattern=${rows}`, at("table.copy.ts")],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME, SCRIPT: script }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    const lines = out.split("\n");
    const named = (start) => lines.filter((l) => start.test(l) && !/# SKIP/.test(l)).map((l) => l.trim().replace(/^(not )?ok \d+ - /, ""));
    const judge = [...new Set(out.match(/(deploy lacks|forbidden) sha256:\w+/g))];
    console.log(`${title}: exit ${code}\n     red: ${named(/^\s*not ok /).join(" | ") || "none"}\n     green: ${named(/^\s*ok /).join(" | ") || "none"}\n     judge: ${judge.join(", ") || "-"}`);
    resolve();
  });
});
const queue = [...FAULTS.entries()];
await Promise.all([1, 2, 3, 4].map(async () => {
  while (queue.length) {
    const [i, fault] = queue.shift();
    await run(fault, i);
  }
}));
