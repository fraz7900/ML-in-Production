// fit | run <stage a|b> [names...]: my faults one after another, stop at the first red test. Results in results.jsonl.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const scratch = new URL("../", import.meta.url).pathname;
const staff = new URL("../../../projects/yaarian/services/backend/src/staff/", import.meta.url).pathname;
const [mode, stage, ...names] = process.argv.slice(2);
const wanted = names.length ? names : Object.keys(FAULTS);
if (mode === "fit") {
  for (const name of Object.keys(FAULTS)) {
    const { file, from } = FAULTS[name];
    const count = readFileSync(staff + file, "utf8").split(from).length - 1;
    if (count !== 1) console.log(`${name}: ${count} matches in ${file}`);
  }
  process.exit(0);
}
const files = stage === "c" ? ["k3k-resize", "k3k-terminal", "k3i-terminal"] : stage === "a"
  ? ["k3k-repro", "k3k-resume", "k3j-", "k3c2-", "codes.test"]
  : ["k3h-", "k3i-missing", "k3i-repro", "k3g-", "k3f-", "k3e-", "k3d2-", "k3c1b", "truth", "decide.test", "decisions.test", "bio.test", "read", "report", "rest", "main.test", "lift-and-end", "command", "tell"];
const marks = () => existsSync(`${scratch}loaded.txt`) ? readFileSync(`${scratch}loaded.txt`, "utf8").split("\n") : [];
for (const name of wanted) {
  const before = marks().filter((l) => l === (stage === "c" ? `child ${name}` : name)).length;
  const started = Date.now();
  spawnSync("node", [`${scratch}run.mjs`, `fault-${stage}-${name}`, stage === "c" ? "new/child.config.mjs" : "new/vitest.config.mjs", "-", "--bail=1", ...files.map((f) => `src/staff/${f}`)],
    { env: { ...process.env, FAULT: name }, stdio: "ignore" });
  const log = readFileSync(`${scratch}logs/fault-${stage}-${name}.log`, "utf8").split("\n");
  const line = JSON.stringify({ name, stage, loaded: marks().filter((l) => l === (stage === "c" ? `child ${name}` : name)).length > before, exit: log.findLast((l) => l.startsWith("exit")),
    red: log.filter((l) => /^\s*×/.test(l)).map((l) => l.trim().slice(0, 190)), tests: log.find((l) => /Tests  /.test(l))?.trim(), s: Math.round((Date.now() - started) / 1000) });
  appendFileSync(`${scratch}results.jsonl`, `${line}\n`);
  console.log(line);
}
