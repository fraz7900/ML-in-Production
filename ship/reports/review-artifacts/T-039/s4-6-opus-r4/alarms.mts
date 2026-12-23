// What stands behind the "B" alarms and behind run 1271 of random.mts. Reads the generated random2.mts and changes the report.
import { readFileSync, writeFileSync } from "node:fs";
const here = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/s4-6-opus-r4/";
let text = readFileSync(`${here}random2.mts`, "utf8");
const swap = (from: string, to: string) => {
  if (!text.includes(from)) throw new Error(`not found: ${from}`);
  text = text.replace(from, () => to);
};
swap('errors.push("B two arrivals too close");', `{
        errors.push("B two arrivals too close");
        const gap = g.at - all[i - 1]!.at;
        console.log("  B", "gap", gap.toFixed(2), "piece needs", ((g.n / rate) * 1000).toFixed(2), "piece before it needs", ((all[i - 1]!.n / rate) * 1000).toFixed(2));
      }`);
swap("const over = all.at(-1)!.at - model;", `const over = all.at(-1)!.at - model;
      if (over < -50 || over > 150) console.log("  END program", all.at(-1)!.at.toFixed(1), "model", model.toFixed(1), "delay", delay, "rate", rate, "holds", JSON.stringify(holds));`);
writeFileSync(`${here}random3.mts`, text);
