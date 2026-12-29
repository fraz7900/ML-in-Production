// Without a test run: does each planted place exist exactly once in the source at this head?
import { readFileSync } from "node:fs";
import { FAULTS as R1 } from "./r1-opus.mjs";
process.env.FAULTS = "none:cases";
const config = readFileSync(new URL("./faults.config.mjs", import.meta.url), "utf8")
  .replace(/export default[\s\S]*$/, "export { FAULTS };").replace("./r1-opus.mjs", new URL("./r1-opus.mjs", import.meta.url).href)
  .replace("fileURLToPath(import.meta.url)", '"/x"');
const { FAULTS } = await import("data:text/javascript;base64," + Buffer.from(config).toString("base64"));
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend/";
let bad = 0;
for (const [name, plan] of Object.entries(FAULTS)) {
  const texts = new Map();
  for (const [file, from, to] of plan) {
    const text = texts.get(file) ?? readFileSync(root + file, "utf8");
    const n = text.split(from).length - 1;
    if (n !== 1) { bad++; console.log(`${name}: ${n} times in ${file}: ${from.slice(0, 70)}`); }
    texts.set(file, text.replace(from, () => to));
  }
}
console.log(`${Object.keys(FAULTS).length} faults, ${Object.keys(R1).length} of them Opus round 1, ${bad} places wrong`);
