// REVIEW S5c3d runner. MUTANT=<name> swaps text while a file loads; SIM=1 points the loop's database imports at ./stubs.ts.
import { appendFileSync } from "node:fs";

import { MUTANTS } from "./mutants.mjs";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
const here = `${root}/data/t041-s5c3d-opus-r1`;
const backend = "/projects/yaarian/services/backend/src/";
const name = process.env.MUTANT;
const mutant = name ? MUTANTS[name] : undefined;
if (name && !mutant) throw new Error(`unknown mutant ${name}`);

const plugin = {
  name: "review-s5c3d",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    let code = source;
    if (mutant && file.endsWith(backend + mutant.file)) {
      const found = code.split(mutant.from).length - 1;
      appendFileSync(`${here}/applied.log`, `${name}: found ${found}\n`);
      if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
      code = code.replace(mutant.from, () => mutant.to);
    }
    // NORETRY=1: a 503 is not asked again. SOON=1: only a 503 that took the closing's whole time is (trial of a repair).
    if ((process.env.NORETRY || process.env.SOON) && file.endsWith(`${backend}test-call-ends.ts`)) {
      const from = `  let reply = await ask();
  for (let again = 0; reply.statusCode === 503 && again < 3; again++) reply = await ask();
`;
      if (!code.includes(from)) throw new Error("retry text not found");
      code = code.replace(from, () => process.env.NORETRY ? "  const reply = await ask();\n" : `  let began = Date.now();
  let reply = await ask();
  for (let again = 0; reply.statusCode === 503 && Date.now() - began > 4_000 && again < 3; again++) { began = Date.now(); reply = await ask(); }
`);
    }
    if (process.env.SIM &&file.endsWith(`${backend}rooms/occupancy.ts`)) {
      for (const module of ["../calls/routes.js", "../db.js", "../delivery.js"]) {
        if (!code.includes(`"${module}"`)) throw new Error(`import ${module} not found`);
        code = code.replace(`"${module}"`, `"${here}/stubs.ts"`);
      }
    }
    return code === source ? null : { code, map: null };
  },
};

export default {
  root,
  cacheDir: `${here}/.vite`,
  plugins: [plugin],
  test: {
    fsModuleCache: false,
    globals: true,
    include: ["data/t041-s5c3d-opus-r1/*.test.ts", "projects/yaarian/services/backend/src/**/*.test.ts"],
    maxWorkers: 1,
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
};
