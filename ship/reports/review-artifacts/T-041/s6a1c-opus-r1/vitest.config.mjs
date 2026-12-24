// Review only. Runs the probes of this folder, or tests of the server, optionally with one deliberate fault (FAULT=name)
// that is put in while the file is loaded: nothing in the source tree changes.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const backend = `${yaarian}services/backend/`;
const faults = JSON.parse(readFileSync(new URL("./faults.json", import.meta.url), "utf8"));
const fault = process.env.FAULT ? faults[process.env.FAULT] : undefined;
if (process.env.FAULT && !fault) throw new Error(`no such fault: ${process.env.FAULT}`);

export default {
  root: backend,
  resolve: { alias: [
    { find: /^@src\/(.*)$/, replacement: `${backend}src/$1` },
    { find: /^@yaarian\/shared$/, replacement: `${yaarian}packages/shared/dist/index.js` },
    { find: /^pg$/, replacement: `${yaarian}node_modules/pg/esm/index.mjs` },
    { find: /^vitest$/, replacement: `${yaarian}node_modules/vitest/dist/index.js` },
    { find: /^fastify$/, replacement: `${yaarian}node_modules/fastify/fastify.js` },
  ] },
  server: { fs: { strict: false } },
  plugins: [{
    name: "fault", enforce: "pre",
    transform(code, id) {
      if (!fault || !id.split("?")[0].endsWith(`services/backend/src/${fault.file}`)) return undefined;
      let changed = code;
      for (const [from, to] of fault.replace) {
        if (changed.split(from).length !== 2) throw new Error(`fault does not fit exactly once: ${from}`);
        changed = changed.replace(from, () => to);
      }
      return { code: changed, map: null };
    },
  }],
  test: {
    include: [process.env.PROBE ? `${here}${process.env.PROBE}` : "src/**/*.test.ts"],
    ...(process.env.PROBE ? { dir: here } : {}),
    testTimeout: 60_000, hookTimeout: 60_000, maxWorkers: 1,
  },
};
