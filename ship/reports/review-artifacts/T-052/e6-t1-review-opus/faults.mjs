// node faults.mjs <lane 0|1>: every fault against the builder's test, then those of the call code and keys against my probe.
import { spawnSync } from "node:child_process";

const lanes = [["keyedNoSecond", "offNoSecond", "own404", "catchGone", "catchAll", "liveFirstGone"],
  ["viewerGone", "nonLiveUndefined", "confirmBang", "stranger403", "createSnapshotGone", "waitFirst"]];
for (const fault of lanes[Number(process.argv[2])]) {
  const { stdout } = spawnSync("node", ["run.mjs", `f-${fault}`, `FAULT=${fault}`], { encoding: "utf8" });
  const lines = stdout.trim().split("\n");
  console.log([lines[0], ...lines.filter((line) => /LOADED FAULT|AssertionError|Error|Tests /.test(line)).slice(0, 5),
    ...lines.filter((line) => line.includes(" × ")).slice(0, 4).map((line) => line.split(" > ").at(-1))].join("\n"));
}
