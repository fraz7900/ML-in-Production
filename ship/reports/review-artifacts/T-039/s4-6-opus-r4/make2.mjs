// random2.mts: the first reviewer's random.mts with the exact criterion of feasible.mts added, nothing else changed.
// Usage of the result: random2.mts <first run> <last run>. Prints every run that check B or C complains about or that ends
// more than 50 ms before the order model, with the exact verdict.
import { readFileSync, writeFileSync } from "node:fs";
const here = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/s4-6-opus-r4/";
let text = readFileSync(`${here}random.mts`, "utf8");
const swap = (from, to) => {
  if (!text.includes(from)) throw new Error(`not found: ${from}`);
  text = text.replace(from, () => to);
};
swap("const all: Array<{ at: number; n: number }> = [];", "const all: Array<{ at: number; n: number; release?: number }> = [];");
swap("all.push({ at: g.at, n: g.data.length });", "all.push({ at: g.at, n: g.data.length, release: Math.max(from, sent) + delay });");
swap("    all.sort((a, b) => a.at - b.at);\n", `    all.sort((a, b) => a.at - b.at);
    for (const s of new Set(all.map((p) => p.release!))) {
      let bytes = 0;
      for (const p of all) if (p.release! >= s) {
        bytes += p.n;
        if (p.at - s - (bytes / rate) * 1000 < -EPS) errors.push("EXACT early");
      }
    }
`);
text = text.slice(0, text.indexOf("const RUNS = "));
text += `
const [first, last] = [Number(process.argv[2]), Number(process.argv[3])];
let exact = 0, alarmsB = 0, before = 0, soonest = Infinity, latest = -Infinity;
for (let n = first; n <= last; n++) {
  const r = await one(head as never, n, false);
  const bad = r.errors.includes("EXACT early");
  exact += Number(bad);
  alarmsB += Number(r.errors.some((e) => e.startsWith("B")));
  soonest = Math.min(soonest, r.soonest);
  latest = Math.max(latest, r.worstLate);
  if (r.soonest < -EPS) before++;
  if (r.soonest < -50 || r.errors.some((e) => e.startsWith("C"))) console.log(n, "holds", r.holds, "soonest", r.soonest.toFixed(1), "latest", r.worstLate.toFixed(1), "exact criterion:", bad ? "BROKEN" : "kept", [...new Set(r.errors)].join("; "));
}
console.log(\`runs \${first} to \${last}: exact criterion broken \${exact}, B alarms \${alarmsB}, before the order model \${before}, soonest \${soonest.toFixed(1)}, latest \${latest.toFixed(1)}\`);
`;
writeFileSync(`${here}random2.mts`, text);
console.log("ok");
