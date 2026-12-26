import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const r = spawnSync(process.execPath, ["../../node_modules/vitest/vitest.mjs", "run", "--config", `${here}vitest.config.mjs`, "--maxWorkers=1"],
  { cwd: root, encoding: "utf8", timeout: 90_000, env: { ...process.env, PROBE: "1", FAULT: "", YAARIAN_TEST_DATABASE: "yaarian_j3fo_test" } });
writeFileSync(`${here}logs/probe.log`, r.stdout + r.stderr);
console.log((r.stdout + r.stderr).split("\n").filter((l) => /PROBE|Tests|Error|FAIL/.test(l)).join("\n"));
