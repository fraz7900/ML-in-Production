// Copies the saved scripts of round 2, unchanged, beside this file. node data/phone-command-opus-r3/take-over.mjs
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url));
const saved = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039";
for (const [from, to] of [
  ["phone-command-astra-r2/checks.mjs", "astra-r2-checks.mjs"],
  ["phone-command-opus-r2/probes.mjs", "opus-r2-probes.mjs"],
  ["phone-command-opus-r2/proc.mjs", "proc.mjs"],
  ["phone-command-opus-r2/proc-child.mjs", "proc-child.mjs"],
  ["phone-command-opus-r2/fake-adb.mjs", "fake-adb.mjs"],
]) copyFileSync(join(saved, from), join(here, to));
console.log("copied");
