// node lanes.mjs <batch>: two lanes of one worker each. The second lane replaces the body of another test file.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const other = "TARGET=calls-off.test.ts";
const t1 = "PROBE=../../projects/yaarian/services/backend/src/t1-ended-pair.test.ts";
const base = "REV=27f2f4440073a7f1bb05e019b8bc930d3cbaa705";
const accept = "accept answers 404 when the call vanishes";
const batches = {
  probes: [
    [["pA", "PROBE=probe.ts", "--", "-t", "P1 pair key"], ["pC", "PROBE=probe.ts", "--", "-t", "P4 |P5 |P6 |P6b |P6c "]],
    [["pB", other, "PROBE=probe.ts", "--", "-t", "P1b |P2 |P3 "], ["pD", other, "PROBE=probe.ts", "RUNS=50", "--", "-t", "P8 "]],
  ],
  // Base and head beside each other, 50 times each: each is the load of the other.
  accept: [
    [["accept-head", "T1_ACCEPT_REPEATS=50", "--", "-t", accept]],
    [["accept-base", other, t1, base, "T1_ACCEPT_REPEATS=50", "--", "-t", accept]],
  ],
  states: [
    [["p7-head", "PROBE=probe.ts", "--", "-t", "P7 "], ["p7-round1", "PROBE=probe.ts", "REV=8db07ae89f347a52a39a858c05a3db571eba9e9b", "--", "-t", "P7 "]],
    [["p7-base", other, "PROBE=probe.ts", base, "--", "-t", "P7 "]],
  ],
  // The suites as they are, with the project's own settings.
  suites: [
    [["s-t1", "PLAIN=1", "--", "src/t1-ended-pair.test.ts", "src/auth/suspended.test.ts", "src/lock-sites"], ["s-calls", "PLAIN=1", "--", "src/calls"]],
    [["s-consent", "PLAIN=1", "--", "src/consent"]],
  ],
  faults: [
    [["f-noFirstLook", "FAULT=noFirstLook", "--", "-t", "skips the key for an ended pair"],
      ["f-noSecondLook", "FAULT=noSecondLook", "--", "-t", "rechecks under the key"],
      ["f-confirmQuiet", "FAULT=confirmQuiet", "--", "-t", "flags missing consent|v3 confirm"]],
    [["f-noFirstLookOff", other, t1, "FAULT=noFirstLookOff", "--", "-t", "PUT waits for an open pair"],
      ["f-noLookAfterProbe", other, t1, "FAULT=noLookAfterProbe", "--", "-t", "media probe"],
      ["f-terminalKept404", "FAULT=terminalKept404", "--", "src/calls-s3b-1642.test.ts", "src/calls-end-races.test.ts", "src/calls-keyed-lockcall.test.ts", "src/calls-s3a-round1.test.ts"]],
  ],
};
const run = (args) => new Promise((resolve) => {
  spawn("node", [join(here, "run.mjs"), ...args], { stdio: "inherit" }).on("exit", resolve);
});
await Promise.all(batches[process.argv[2]].map(async (lane) => { for (const args of lane) await run(args); }));
