// K3g head: probes, then Astra's a5, then the planted faults, each as one run with one worker.
import { spawnSync } from "node:child_process";
const here = new URL(".", import.meta.url).pathname;
const run = (log, folder, set, ...rest) => {
  const { stdout } = spawnSync("node", [`${here}run.mjs`, log, folder, "none", ...rest],
    { encoding: "utf8", env: { ...process.env, FAULT_SET: set }, timeout: 1_750_000 });
  console.log(log, stdout.trim());
};
const what = process.argv[2];
const probes = (names) => names.flatMap((name) => ["--project", `probe-${name}`]);
if (what === "probes") {
  run("g-own", "k3", "faults-r2", ...probes(["own"]));
  run("g-old", "k3", "faults-r2", ...probes(["now", "flood", "histories", "terminal", "sentences"]));
  run("g-a5", "a5", "faults-r2");
}
if (what === "faults") run("g-faults", "k3", "faults-r2", "--project", "fault-*");
