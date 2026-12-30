// Runs independent programs side by side inside one hold of the lock and prints each output whole when it ends.
// Usage: node together.mjs one | two
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tree = path.resolve(here, "../.."), yaarian = path.join(tree, "projects/yaarian");
const at = (name) => path.join(here, name);
const SETS = {
  one: [
    ["probe, GNU tools", "node", [at("probe.mjs")], tree],
    ["probe, uutils", "node", [at("probe.mjs")], tree, { TOOLS: "uutils" }],
    ["regression.py", "python3", [at("astra/regression.py")], tree],
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`duration.py ${n}`, "python3", [at(`astra-${n}/duration.py`)], tree]),
  ],
  probes: [
    ["probe, GNU tools", "node", [at("probe.mjs")], tree],
    ["probe, uutils", "node", [at("probe.mjs")], tree, { TOOLS: "uutils" }],
  ],
  repaired: [
    ["lock users, REPAIRED copy", "bash", [at("lock-users.sh")], tree, { LOOK_UNDER_TEST: at("repaired/infra/server/look.sh") }],
    ["probe, REPAIRED copy", "node", [at("probe.mjs"), "^all well|three slashes|@ in the path"], tree, { LOOK_UNDER_TEST: at("repaired/infra/server/look.sh") }],
    ["look.test.ts, REPAIRED copy", "node", [at("repaired/scripts/look.test.ts")], tree],
  ],
  faults: [
    ["lock users", "bash", [at("lock-users.sh")], tree],
    ["mutate.mjs", "node", [at("mutate.mjs")], tree],
  ],
  last: [
    ...["", "uutils"].flatMap((TOOLS) => [
      [`probe again, the cases that shared a lock ${TOOLS}`, "node", [at("probe.mjs"), "^(all well|docker: |curl: (missing|ends|fails|nonsense)|flock: (missing|fails))"], tree, { TOOLS }],
      [`probe, REPAIRED copy ${TOOLS}`, "node", [at("probe.mjs"), "^all well|deaf|three slashes|@ in the path"], tree, { TOOLS, LOOK_UNDER_TEST: at("repaired/infra/server/look.sh") }],
    ]),
    ["look.test.ts, REPAIRED copy", "node", [at("repaired/scripts/look.test.ts")], tree],
  ],
  two: [
    ["the real set", "node", [at("real.mjs")], tree],
    ["lock users", "bash", [at("lock-users.sh")], tree],
    ["look.test.ts", "npx", ["--no-install", "tsx", "scripts/look.test.ts"], yaarian],
    ["typecheck", "npm", ["run", "typecheck"], yaarian],
    ["lint", "npx", ["--no-install", "eslint", ".", "--ignore-pattern", "apps/mobile/data/**"], yaarian],
  ],
};
await Promise.all(SETS[process.argv[2]].map(([name, command, args, cwd, env]) => new Promise((resolve) => {
  const began = Date.now();
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    console.log(`\n######## ${name}: exit ${code} in ${((Date.now() - began) / 1000).toFixed(0)} s\n${out}`);
    resolve();
  });
})));
