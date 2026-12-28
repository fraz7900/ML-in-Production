// node faults.mjs <fault>...   each fault against the slice's own test file, one after another
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
for (const fault of process.argv.slice(2)) {
  const file = fault === "late-commit" ? "src/pr105-astra-schedules.test.ts" : "src/rooms/erased-call.test.ts";
  const run = spawnSync("node", [`${here}run.mjs`, `fault-${fault}`, fault, file], { encoding: "utf8" });
  console.log(`== ${fault}\n${run.stdout}`);
}
