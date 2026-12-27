import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { faults as originalFaults } from "./original-faults.mjs";
import { FAULTS as reviewerFaults } from "./reviewer-faults.mjs";

const clock = "f7-clock.test.ts";
const story = "f7-story.test.ts";
const faults = {
  o1: { ...reviewerFaults.o1, test: "a 23-hour rollback protects", suite: clock },
  o2: { ...reviewerFaults.o2, test: "a chat that cannot be erased", suite: clock },
  "x5-b": { ...reviewerFaults.x5, test: "D deletes while suspended with D at account_b", suite: story, runs: 3 },
  "x5-a": {
    ...reviewerFaults.x5,
    to: reviewerFaults.x5.to.replace("account_a", "account_b"),
    test: "D deletes while suspended with D at account_a", suite: story, runs: 3,
  },
  "f7-1": { ...originalFaults[0], test: "D is suspended with D at account_a", suite: story },
  "f7-5": { ...originalFaults[4], suite: clock },
  "f7-8": { ...originalFaults[7], test: "no pair writes before or after erasure", suite: "f7-pairs.test.ts" },
  pause: {
    file: `safety/erase/${clock}`, suite: clock, test: "case 5: erase", green: true,
    from: "            expect(retained).toEqual(intact);",
    to: (pauseMark) => `            if (!f7Paused) {
              f7Paused = true;
              f7Proof(${JSON.stringify(fileURLToPath(pauseMark))}, ${JSON.stringify("300 ms before releasing the holder\n")});
              await delay(300);
            }
            expect(retained).toEqual(intact);`,
  },
};

function prove(id) {
  const fault = faults[id];
  if (!fault) throw new Error(`Unknown F7c fault ${id}`);
  const source = new URL("../../projects/yaarian/services/backend/src/" + fault.file, import.meta.url);
  const prior = readFileSync(source, "utf8");
  if (prior.split(fault.from).length !== 2) throw new Error(`Unexpected anchor for ${id}`);
  for (let run = 1; run <= (fault.runs ?? 1); run++) {
    const stem = `${id}-${run}`;
    const marker = new URL(`${stem}.loaded`, import.meta.url);
    const pauseMark = new URL(`${stem}.paused`, import.meta.url);
    const proof = `${stem} loaded\n`;
    const change = typeof fault.to === "function" ? fault.to(pauseMark) : fault.to;
    writeFileSync(marker, "");
    if (fault.green) writeFileSync(pauseMark, "");
    let processResult;
    try {
      writeFileSync(source, prior.replace(fault.from, () => change)
        + '\nimport { writeFileSync as f7Proof } from "node:fs";\n'
        + (fault.green ? "let f7Paused = false;\n" : "")
        + `f7Proof(${JSON.stringify(fileURLToPath(marker))}, ${JSON.stringify(proof)});\n`);
      processResult = spawnSync("bash", ["data/f7c/check.sh", "test", `src/safety/erase/${fault.suite}`, "-t", fault.test],
        { encoding: "utf8" });
    } finally {
      writeFileSync(source, prior);
    }
    const output = (processResult.stdout ?? "") + (processResult.stderr ?? "");
    writeFileSync(new URL(`${stem}.log`, import.meta.url), output);
    const expected = fault.green
      ? processResult.status === 0 && output.includes("1 passed") && readFileSync(pauseMark, "utf8").includes("300 ms")
      : processResult.status === 1 && output.includes("1 failed") && output.includes("AssertionError:");
    if (!expected || readFileSync(marker, "utf8") !== proof) {
      console.error(output);
      throw new Error(`Missing proof for ${stem}`, { cause: processResult.error });
    }
    console.log(`${stem}: loaded, ${fault.green ? "green with pause" : "targeted assertion red"}, restored`);
  }
}

for (const id of process.argv.slice(2)) prove(id);
