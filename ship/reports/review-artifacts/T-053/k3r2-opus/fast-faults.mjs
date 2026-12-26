// Planted faults, the same tests for each as before, in less time; one run at a time, one worker.
// 1. each fault alone against the short files (--bail=1). 2. all that stayed green together against every file of theirs.
// 3. only if that is red: each of them alone against the rest. node data/k3r2o/fast-faults.mjs <log> all|<names...>
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
const { FAULTS } = await import(`./k3/${process.env.FAULT_SET ?? "faults-r2"}.mjs`);
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const SHORT = (process.env.SHORT ?? "k3g-closings,k3f-repro,k3e-repro,k3d2-points,bio").split(",").map((name) => `src/staff/${name}.test.ts`);
const [log, ...asked] = process.argv.slice(2);
const names = asked[0] === "all" ? Object.keys(FAULTS) : asked;
const file = `${here}logs/${log}.log`;
writeFileSync(file, "");
const note = (text) => appendFileSync(file, `${text}\n`);
function run(project, env, bail = true) {
  const from = Date.now();
  const { stdout, stderr, status } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
    ["run", "--config", `${here}k3/vitest.config.mjs`, "--project", `fault-${project}`, "--maxWorkers=1", "--no-file-parallelism", ...bail ? ["--bail=1"] : []],
    { cwd: backend, encoding: "utf8", timeout: 600_000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, ...env, NO_COLOR: "1", YAARIAN_TEST_DATABASE: "yaarian_k3r2o_test" } });
  const all = stdout + stderr;
  const reds = [...new Set([...all.matchAll(/FAIL\s+(.*)/g)].map((one) => one[1]))];
  const applied = new Set([...all.matchAll(/APPLIED (\S+) (\S+)/g)].map((one) => one[2]));
  return { all, reds, applied, ok: status === 0, took: Math.round((Date.now() - from) / 1000) };
}
const verdict = (name, stage, { all, reds, applied, ok, took }) => note(`${applied.size > 0 ? "loaded" : "NOT LOADED"} `
  + `${ok ? "GREEN" : reds.length > 0 ? "red  " : "ERROR"} ${name} ${stage} ${took}s ${(reds[0] ?? (ok ? "" : all.slice(-300))).slice(0, 200)}`);
const left = [];
for (const name of names) {
  const files = FAULTS[name].tests.filter((test) => SHORT.includes(test));
  if (files.length === 0) { left.push(name); continue; }
  const got = run(name, { FAULT_FILES: files.join(",") });
  verdict(name, "short", got);
  if (got.ok) left.push(name);
}
const groups = Map.groupBy(left, (name) => FAULTS[name].tests.join());
for (const group of groups.values()) {
  const rest = FAULTS[group[0]].tests.filter((test) => !SHORT.includes(test));
  if (rest.length === 0) continue;
  const got = run("joined", { FAULT_JOIN: group.join(","), FAULT_FILES: rest.join(",") }, false);
  note(`JOINED ${got.ok ? "GREEN" : "red"} ${got.took}s [${group.join(", ")}] files ${[...got.applied].join(" ")} ${got.reds.slice(0, 12).join(" || ")}`);
  if (got.ok) continue;
  for (const name of group) verdict(name, "rest", run(name, { FAULT_FILES: rest.join(",") }));
}
note("END");
