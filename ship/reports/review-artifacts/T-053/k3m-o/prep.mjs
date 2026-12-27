// Copies the older probes (main checkout, only read) into old/{m,l,k}/ of THIS folder and adapts only three things: the
// database name, the tmux socket name, and how many folders up the worktree root is. Writes nowhere else.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const here = new URL(".", import.meta.url).pathname;
const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/";
const FILES = {
  m: ["k3m-s", ["s/kit.ts", "c2/kit.ts", "loops.probe.test.ts", "notice.probe.test.ts", "screen.probe.test.ts",
    "own/pause.probe.test.ts", "own/route.probe.test.ts", "own/terminal.probe.test.ts"]],
  k: ["k3kstack2-s", ["s/kit.ts", "r2/kit.ts", "c/kit.ts", "c2/kit.ts", "ack.probe.test.ts", "extra.probe.test.ts",
    "fresh.probe.test.ts", "state.probe.test.ts", "c/hold.probe.test.ts", "c/resume.probe.test.ts", "own/cut.probe.test.ts",
    "own/final.probe.test.ts", "own/races.probe.test.ts", "own/redraw.probe.test.ts", "own/truth.probe.test.ts",
    "own/tty.probe.test.ts"]],
};
for (const [to, [folder, names]] of Object.entries(FILES)) for (const name of names) {
  const text = readFileSync(`${from}${folder}/${name}`, "utf8").replace(/yaarian_k3(ms|ls|rs|ro)_/g, "yaarian_k3mo_")
    .replaceAll("\"../../../projects/", "\"../../../../../projects/");
  const file = `${here}old/${to}/${name}`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
console.log("copied");
