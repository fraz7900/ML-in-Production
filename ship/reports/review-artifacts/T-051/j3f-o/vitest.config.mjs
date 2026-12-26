import { fileURLToPath } from "node:url";
import { faults } from "./faults.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const name = process.env.FAULT;
const plugin = {
  name: "fault", enforce: "pre",
  transform(code, id) {
    if (!name) return;
    const [file, from, to] = faults[name];
    if (id.split("?")[0] !== root + file) return;
    if (code.split(from).length !== 2) throw new Error(`FAULT_TARGET ${name} ${code.split(from).length - 1}`);
    process.stderr.write(`LOADED ${name}\n`);
    return { code: code.replace(from, () => to), map: null };
  },
};
export default {
  root,
  plugins: [plugin],
  cacheDir: `${here}cache-${process.env.LANE ?? "p"}`,
  test: {
    testTimeout: 15_000, hookTimeout: 15_000,
    experimental: { fsModuleCache: false },
    ...(process.env.PROBE ? { dir: here, include: ["*.probe.test.ts"] } : {}),
  },
};
