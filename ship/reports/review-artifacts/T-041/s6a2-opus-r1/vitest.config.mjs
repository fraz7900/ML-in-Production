// Runs the committed tests, or the probe beside this file, with one deliberate fault applied in memory (env FAULT).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const faults = JSON.parse(readFileSync(`${here}faults.json`, "utf8"));
const name = process.env.FAULT;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`no such fault: ${name}`);

const plugin = {
  name: "deliberate-fault",
  enforce: "pre",
  transform(code, id) {
    if (!fault || !id.split("?")[0].endsWith(fault.file)) return undefined;
    if (code.split(fault.from).length !== 2) throw new Error(`fault ${name}: text found ${code.split(fault.from).length - 1} times`);
    console.log(`FAULT-APPLIED ${name}`);
    return { code: code.replace(fault.from, () => fault.to), map: null };
  },
};

export default {
  root: process.env.PROBE ? here : `${yaarian}services/backend`,
  plugins: [plugin],
  resolve: { alias: process.env.PROBE ? [
    { find: /^vitest$/, replacement: `${yaarian}node_modules/vitest/dist/index.js` },
    { find: /^@yaarian\/shared$/, replacement: `${yaarian}packages/shared/dist/index.js` },
    { find: /^@src\//, replacement: `${yaarian}services/backend/src/` },
  ] : [] },
  server: { fs: { strict: false } },
  test: { testTimeout: 60000, hookTimeout: 30000, maxWorkers: 1 },
};
