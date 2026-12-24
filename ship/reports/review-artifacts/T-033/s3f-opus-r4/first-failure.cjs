// From the traces: a Block on a ringing call that fails while that ended call is in front. Is it in a live region or spoken?
const { readFileSync } = require("node:fs");
const DOUBT = "We don't know if this person is blocked. Please try again.";
for (const copy of ["old", "head"])
  for (const system of ["ios", "android"]) {
    const runs = JSON.parse(readFileSync(`${__dirname}/traces/${copy}-${system}.json`, "utf8"));
    const seen = { firstFailures: 0, spoken: 0, live: 0 };
    let example = null;
    for (const { seed, trace } of runs) {
      const names = trace.map((step) => step[0]).join(" > ");
      const match = /^(ring \w+) > Block > fail 0/.exec(names);
      if (match === null || !trace[2][3].includes(DOUBT)) continue;
      seen.firstFailures += 1;
      if (trace[2][1].includes(DOUBT)) seen.spoken += 1;
      if (trace[2][2].includes(DOUBT)) seen.live += 1;
      example ??= { seed, screen: trace[2][3].slice(-8) };
    }
    console.log(copy, system, JSON.stringify(seen), JSON.stringify(example));
  }
