// The project's own tests with one planted fault (FAULT) in bio.ts or friends.ts; nothing on disk changes.
import { appendFileSync } from "node:fs";
import { FAULTS } from "./fault-list.mjs";
const name = process.env.FAULT ?? "none";
export default {
  root: new URL("../../projects/yaarian/packages/shared/", import.meta.url).pathname,
  cacheDir: new URL(`./cache-${name}/`, import.meta.url).pathname,
  plugins: [{
    name: "fault", enforce: "pre",
    transform(code, id) {
      const fault = FAULTS[name];
      if (!fault || !id.endsWith(`/src/${fault[0]}`)) return null;
      if (code.split(fault[1]).length !== 2) throw new Error(`fault ${name} does not fit once`);
      appendFileSync(new URL("./loaded.txt", import.meta.url), `${name}\n`);
      return { code: code.replace(fault[1], () => fault[2]), map: null };
    },
  }],
  // The cache on disk does not know the fault: it gave the code of one fault to the next run.
  test: { fsModuleCache: false, experimental: { fsModuleCache: false }, include: ["src/bio.test.ts", "src/contracts.test.ts"], reporters: ["dot"] },
};
