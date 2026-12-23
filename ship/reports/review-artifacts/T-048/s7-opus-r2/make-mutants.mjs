// Reviewer scratch (T-048 S7 round 2, Opus): one full source copy per mutant, each with one part of the repair taken out.
import { cpSync, readFileSync, writeFileSync } from "node:fs";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t048-s7-opus-r2/services";
const mutants = {
  control: [],
  snapshotKeeps: ["db.ts", "    if (isConnectionLost(error)) {\n      discard ??= error instanceof Error ? error : true;\n    }\n", ""],
  withinCommit: ["budget.ts", " || isConnectionLost(error)) destroy(error);", ") destroy(error);"],
  withinBegin: ["budget.ts", "      if (isConnectionLost(error)) destroy(error);\n      throw error;", "      throw error;"],
  withinStatement: ["budget.ts", "      if (isConnectionLost(error)) destroy(error);\n      throw isTimeout", "      throw isTimeout"],
  noGuard: ["app.ts", "    partition.on(\"connect\", guardClient);\n    partition.on(\"acquire\", guardClient);\n", ""],
  noAcquire: ["app.ts", "    partition.on(\"acquire\", guardClient);\n", ""],
  pileUp: ["app.ts", "    if (guardedDbClients.has(client)) return;\n", ""],
  logEach: ["app.ts", "      if (loggedDbClients.has(client)) return;\n", ""],
  noReleaseLine: ["app.ts", "      if (error instanceof Error && isConnectionLost(error)) logLostClient(client);\n", ""],
  lineForEveryRelease: ["app.ts", "if (error instanceof Error && isConnectionLost(error)) logLostClient", "if (error instanceof Error) logLostClient"],
};
for (const [name, [file, from, to]] of Object.entries(mutants)) {
  for (const part of ["src", "migrations", "package.json", "tsconfig.json"]) cpSync(`${root}/head/${part}`, `${root}/${name}/${part}`, { recursive: true });
  if (!file) continue;
  const path = `${root}/${name}/src/${file}`;
  const code = readFileSync(path, "utf8");
  if (code.split(from).length !== 2) throw new Error(`${name} does not apply exactly once`);
  writeFileSync(path, code.replace(from, to));
}
console.log(Object.keys(mutants).join(" "));
