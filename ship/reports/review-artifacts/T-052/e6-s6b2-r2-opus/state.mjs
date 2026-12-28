// What became of each run: a run counts only when its log shows real tests. Reads only.
import { existsSync, readFileSync, readdirSync } from "node:fs";
const mine = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/t052-s6b2r2-o";
const loaded = existsSync(`${mine}/faults-loaded.txt`) ? readFileSync(`${mine}/faults-loaded.txt`, "utf8") : "";
for (const log of readdirSync(mine).filter((f) => f.endsWith(".log")).sort()) {
  const text = readFileSync(`${mine}/${log}`, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
  const tests = /^\s*Tests\s+(.*)$/m.exec(text)?.[1];
  const fault = /^fault-(\w+)\.log$/.exec(log)?.[1];
  const mark = fault ? (loaded.includes(`FAULT LOADED ${fault} `) ? "loaded" : "NOT LOADED") : "";
  console.log(log, text ? tests ?? "running, or no tests" : "empty: waits, or ended at the lock", mark);
  if (fault && tests) for (const m of text.matchAll(/^ FAIL {2}(.*)\n(.*)/gm)) console.log("     ", m[1].slice(0, 170), "\n        ", m[2].slice(0, 200));
}
