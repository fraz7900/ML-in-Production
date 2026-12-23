// Type-check probes for vitest.config.ts in the scratch copy.
import { readFileSync, writeFileSync } from "node:fs";

const root = `${import.meta.dirname}/yaarian/services/backend`;
const config = readFileSync(`${root}/vitest.config.ts`, "utf8");
const write = (name, text) => writeFileSync(`${root}/${name}`, text);
const project = (rootDir, files) => JSON.stringify({ extends: "../../tsconfig.base.json",
  compilerOptions: { rootDir, noEmit: true, types: ["node"] }, files });

write("vitest.probe-workers.config.ts", config.replace("maxWorkers: 4", "maxWorkerz: 4"));
write("vitest.probe-timeout.config.ts", config.replace("testTimeout:", "testTimeoutt:"));
write("vitest.probe-direct.config.ts", config.replace("...(process.env.CI ? { maxWorkers: 4 } : {}),", "maxWorkerz: 4,"));
write("tsconfig.oneline.json", JSON.stringify({ extends: "./tsconfig.json", include: ["src/app.ts", "vitest.config.ts"] }));
write("tsconfig.good.json", project(".", ["vitest.config.ts"]));
write("tsconfig.workers.json", project(".", ["vitest.probe-workers.config.ts"]));
write("tsconfig.timeout.json", project(".", ["vitest.probe-timeout.config.ts"]));
write("tsconfig.direct.json", project(".", ["vitest.probe-direct.config.ts"]));
