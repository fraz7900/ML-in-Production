import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { faults } from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/f6e-o/faults.mjs";

const [file, original, replacement] = faults.listFailureSilent;
export default {
  root: fileURLToPath(new URL("./after/projects/yaarian/services/backend", import.meta.url)),
  cacheDir: fileURLToPath(new URL("./list-fault-cache", import.meta.url)),
  test: { fsModuleCache: false, testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "listFailureSilent",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(`/src/${file}.ts`)) return;
      if (code.split(original).length !== 2) throw new Error("Expected exactly one list failure handler");
      appendFileSync(new URL("./fault-loads.log", import.meta.url), `listFailureSilent ${id}\n`);
      return { code: code.replace(original, replacement), map: null };
    },
  }],
};
