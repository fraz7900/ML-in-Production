// Compares the call traces of two commits step by step: what was asked to be spoken, the live regions, and the texts on screen.
const { readFileSync } = require("node:fs");
const [one, two] = process.argv.slice(2);
for (const system of ["ios", "android"]) {
  const read = (copy) => JSON.parse(readFileSync(`${__dirname}/traces/${copy}-${system}.json`, "utf8"));
  const a = read(one);
  const b = read(two);
  let steps = 0;
  const count = { action: 0, spoken: 0, live: 0, screen: 0 };
  const first = [];
  a.forEach((run, r) =>
    run.trace.forEach((step, s) => {
      steps += 1;
      const other = b[r].trace[s] ?? [];
      ["action", "spoken", "live", "screen"].forEach((part, i) => {
        if (JSON.stringify(step[i]) === JSON.stringify(other[i])) return;
        count[part] += 1;
        if (first.length < 2) first.push({ seed: run.seed, before: run.trace.slice(0, s + 1).map((x) => x[0]), part, [one]: step[i], [two]: other[i] });
      });
    }),
  );
  console.log(system, one, "/", two, "steps", steps, "different", JSON.stringify(count), JSON.stringify(first));
}
