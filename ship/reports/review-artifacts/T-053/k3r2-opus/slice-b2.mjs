// b2 head: own rows, the old bio probe, the planted faults, then the touched tests with typecheck and lint; one after the other.
import { spawnSync } from "node:child_process";
const here = new URL(".", import.meta.url).pathname;
const run = (script, args, env = {}) => {
  const { stdout } = spawnSync("node", [`${here}${script}`, ...args],
    { encoding: "utf8", env: { ...process.env, ...env }, timeout: 1_750_000 });
  console.log(script, args[0], stdout.trim());
};
run("run.mjs", ["b2-own", "k3", "none", "--project", "probe-own", "--project", "probe-more", "-t", "b2"]);
run("run.mjs", ["b2-bio", "k3", "none", "--project", "probe-bio"]);
run("fast-faults.mjs", ["b2-faults", "all"], { FAULT_SET: "faults-b2", SHORT: "bio" });
run("checks.mjs", ["b2", "src/staff", "src/lock-sites", "src/pair-lock", "src/auth/account-status", "src/bio-opener"]);
