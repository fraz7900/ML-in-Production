import { execFileSync } from "node:child_process";
import base from "../../projects/yaarian/services/backend/vitest.config.js";
import { faults } from "./faults.mjs";

const name = process.env.K3S_FAULT;
const fault = name && faults[name as keyof typeof faults];
if (!fault) throw new Error(`Unknown K3s fault: ${name}`);
const [module, , before, after] = fault;
const pinned = name === "pinnedMenu" ? execFileSync("git", ["show",
  "9d9016706dd0b33fe2c4f5d2b329000d98ed780f:projects/yaarian/services/backend/src/staff/menu.ts"], { encoding: "utf8" }) : undefined;

export default {
  ...base,
  plugins: [{
    name: "k3s-fault",
    enforce: "pre",
    transform(source: string, id: string) {
      if (!id.endsWith(`/src/staff/${module}.ts`)) return;
      if (!pinned && source.split(before).length !== 2) throw new Error(`Expected one target for ${name} in ${id}`);
      const mark = `K3S_LOADED ${name} ${module}.ts`;
      return `console.info(${JSON.stringify(mark)});\n${pinned ?? source.replace(before, () => after)}`;
    },
  }],
};
