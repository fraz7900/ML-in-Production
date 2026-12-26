import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lanes } from "./faults.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const name = process.env.FAULT;
const plugin = {
  name: "fault", enforce: "pre",
  transform(code, id) {
    if (!name) return;
    const [file, from, to] = lanes[process.env.LANE][name];
    if (id.split("?")[0] !== root + file) return;
    if (code.split(from).length !== 2) throw new Error(`FAULT_TARGET ${name} ${code.split(from).length - 1}`);
    appendFileSync(`${here}logs/loaded.txt`, `LOADED ${name}\n`);
    return { code: code.replace(from, () => to), map: null };
  },
};
export default {
  root, plugins: [plugin], cacheDir: `${here}cache-${process.env.LANE}`,
  test: { testTimeout: 15_000, hookTimeout: 15_000, experimental: { fsModuleCache: false } },
};
