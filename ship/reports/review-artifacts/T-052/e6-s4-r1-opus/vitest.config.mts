// Scratch config of the Opus review of T-052 S4. SCRATCH=1 runs the probe files of this folder; FAULT=<name> plants one
// fault in memory (the source files are never touched) and writes a line to faults-loaded.log when it was loaded.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { faults } from "./faults.mts";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const name = process.env.FAULT;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`unknown fault ${name}`);

export default {
  root: `${yaarian}services/backend`,
  resolve: process.env.SCRATCH ? { alias: [
    { find: /^vitest$/, replacement: `${yaarian}node_modules/vitest/dist/index.js` },
    { find: /^pg$/, replacement: `${yaarian}node_modules/pg/esm/index.mjs` },
  ] } : {},
  plugins: [{
    name: "planted-fault",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      if (!fault || !id.split("?")[0]!.endsWith(fault.file)) return undefined;
      if (code.split(fault.from).length !== 2) throw new Error(`fault ${name}: text found ${code.split(fault.from).length - 1} times`);
      appendFileSync(`${here}faults-loaded.log`, `${new Date().toISOString()} ${name} loaded into ${fault.file}\n`);
      return { code: code.replace(fault.from, () => fault.to), map: null };
    },
  }],
  test: {
    testTimeout: 60_000,
    hookTimeout: 30_000,
    ...(process.env.SCRATCH ? { dir: here, include: ["*.test.ts"] } : {}),
  },
};
