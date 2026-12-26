// Faults of the reviewer. A1OPUS_FAULT names one; it prints a line when it has been put into a loaded file, and throws
// when its text is not there. No tracked file is changed. A1OPUS_PROBE=1 runs the probes of this folder instead.
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const modules = fileURLToPath(new URL("../../projects/yaarian/node_modules/", import.meta.url));
const FAULTS = {
  // Half of F-T-052-211: only endForBarred loses its guard.
  barred: ["/auth/close-account.ts", "await uncommitted(between());", "await between();"],
  // F-T-052-226: the key asks only whether some transaction runs on its client.
  mark: ["/src/db.ts", "this.#mark !== undefined && this.#mark === markOf(this.#db) && this.#mark.running",
    "markOf(this.#db)?.running === true"],
  // F-T-051-237: a route's own Vary is replaced.
  vary: ["/src/client-version.ts", "vary ? `${String(vary)}, ${CLIENT_VERSION_HEADER}` : CLIENT_VERSION_HEADER",
    "CLIENT_VERSION_HEADER"],
  // F-T-052-227: only the second message is lost.
  connect: ["/src/app.ts", ', "Connection terminated due to connection timeout"', ""],
};
const name = process.env.A1OPUS_FAULT;
const fault = name ? FAULTS[name] : undefined;
if (name && !fault) throw new Error(`no fault ${name}`);

export default {
  plugins: fault ? [{
    name: "a1opus-fault", enforce: "pre",
    transform(code, id) {
      const [file, from, to] = fault;
      if (!id.split("?")[0].endsWith(file)) return undefined;
      if (!code.includes(from)) throw new Error(`fault ${name}: text not found in ${id}`);
      console.log(`FAULT LOADED ${name} ${id}`);
      return code.replace(from, () => to);
    },
  }] : [],
  resolve: { alias: process.env.A1OPUS_PROBE ? [
    { find: /^vitest$/, replacement: `${modules}vitest/dist/index.js` },
    { find: /^pg$/, replacement: `${modules}pg/esm/index.mjs` },
  ] : [] },
  test: { testTimeout: 15_000, hookTimeout: 30_000,
    ...(process.env.A1OPUS_PROBE ? { include: [`${here}*.probe.test.ts`], dir: here } : {}) },
};
