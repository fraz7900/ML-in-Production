// Reviewer scratch (T-048 S7 round 2, Opus): takes one part of the repair out while the test file runs. MUT names it.
import { defineConfig } from "vitest/config";

const mutants: Record<string, [file: string, from: string, to: string][]> = {
  none: [],
  transactKeeps: [["/src/db.ts", "        markDiscard(error);\n", ""]],
  snapshotKeeps: [["/src/db.ts", "    if (isConnectionLost(error)) {\n      discard ??= error instanceof Error ? error : true;\n    }\n", ""]],
  withinCommit: [["/src/budget.ts", " || isConnectionLost(error)) destroy(error);", ") destroy(error);"]],
  withinBegin: [["/src/budget.ts", "      if (isConnectionLost(error)) destroy(error);\n      throw error;", "      throw error;"]],
  withinStatement: [["/src/budget.ts", "      if (isConnectionLost(error)) destroy(error);\n      throw isTimeout", "      throw isTimeout"]],
  noGuard: [["/src/app.ts", "    partition.on(\"connect\", guardClient);\n    partition.on(\"acquire\", guardClient);\n", ""]],
  noAcquire: [["/src/app.ts", "    partition.on(\"acquire\", guardClient);\n", ""]],
  pileUp: [["/src/app.ts", "    if (guardedDbClients.has(client)) return;\n", ""]],
  logEach: [["/src/app.ts", "      if (loggedDbClients.has(client)) return;\n", ""]],
  noReleaseLine: [["/src/app.ts", "      if (error instanceof Error && isConnectionLost(error)) logLostClient(client);\n", ""]],
  lineForEveryRelease: [["/src/app.ts", "if (error instanceof Error && isConnectionLost(error)) logLostClient", "if (error instanceof Error) logLostClient"]],
};
const chosen = mutants[process.env.MUT ?? "none"];
if (!chosen) throw new Error("unknown mutant");

export default defineConfig({
  cacheDir: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t048-s7-opus-r2/cache/${process.env.MUT ?? "none"}`,
  plugins: [{
    name: "mutant",
    enforce: "pre",
    transform(code: string, id: string) {
      if (process.env.SHOW) process.stderr.write(`transform ${id}\n`);
      let out = code;
      for (const [file, from, to] of chosen) {
        if (!id.split("?")[0]!.endsWith(file)) continue;
        if (!out.includes(from)) throw new Error(`mutant does not apply: ${file}`);
        out = out.replace(from, to);
        console.log(`mutant applied in ${file}`);
      }
      return out === code ? undefined : { code: out, map: null };
    },
  }],
});
