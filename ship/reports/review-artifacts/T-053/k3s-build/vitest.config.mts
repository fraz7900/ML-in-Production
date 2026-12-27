import base from "../../projects/yaarian/services/backend/vitest.config.js";
import { faults } from "./faults.mjs";

const name = process.env.K3S_FAULT;
const fault = name && faults[name as keyof typeof faults];
if (!fault) throw new Error(`Unknown K3s fault: ${name}`);
const [module, , before, after] = fault;

export default {
  ...base,
  plugins: [{
    name: "k3s-fault",
    enforce: "pre",
    transform(source: string, id: string) {
      if (!id.endsWith(`/src/staff/${module}.ts`)) return;
      if (source.split(before).length !== 2) throw new Error(`Expected one target for ${name} in ${id}`);
      const mark = `K3S_LOADED ${name} ${module}.ts`;
      return `console.info(${JSON.stringify(mark)});\n${source.replace(before, () => after)}`;
    },
  }],
};
