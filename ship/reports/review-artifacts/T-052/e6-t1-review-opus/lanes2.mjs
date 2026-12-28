// node lanes2.mjs <0|1>: the second set of runs, one after the other in each lane.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const stamp = ["src/consent-legacy-rise-stamps.test.ts", "-t", "one statement"];
const lanes = [[
  ["susp-head", "--", "src/auth/suspended.test.ts"],
  ["susp-repair2", "FAULT=createSnapshotGone", "--", "src/auth/suspended.test.ts"],
  ["forced-new", "CONFIG=forced.mjs", "--", ...stamp],
  ["forced-old", "CONFIG=forced.mjs", "OLD=1", "--", ...stamp],
  ["forced-second", "CONFIG=forced.mjs", "SECOND=1", "--", ...stamp],
  ["p8-head", "PROBE=probe.ts", "--", "-t", "P8"],
  ["p8-base", "BASE=1", "PROBE=probe.ts", "--", "-t", "P8"],
], [
  ["p-catchGone", "FAULT=catchGone", "PROBE=probe.ts", "--", "-t", "P4"],
  ["p-catchAll", "FAULT=catchAll", "PROBE=probe.ts", "--", "-t", "P4"],
  ["p-own404", "FAULT=own404", "PROBE=probe.ts", "--", "-t", "P2 suspendMe"],
  ["p-repair", "FAULT=createSnapshotGone", "PROBE=probe.ts", "--", "-t", "P1|P2|P7"],
  ["extra", "--", ...readFileSync("extra.txt", "utf8").trim().split("\n")],
]];
for (const args of lanes[Number(process.argv[2])]) {
  const { stdout } = spawnSync("node", ["run.mjs", ...args], { encoding: "utf8" });
  console.log(stdout.split("\n").filter((line) => !line.includes("LOADED BASE")).join("\n").slice(0, 2500));
}
