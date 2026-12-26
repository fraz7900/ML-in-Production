// Loaded in the staff command's own process: plants one of my faults in one src/staff file, and leaves a mark.
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { FAULTS } from "./faults.mjs";
const name = new URL(import.meta.url).searchParams.get("fault");
const { file, from, to } = FAULTS[name];
const target = new URL(`../../../projects/yaarian/services/backend/src/staff/${file}`, import.meta.url).href;
const marks = new URL("../loaded.txt", import.meta.url).pathname;
registerHooks({
  load(url, context, nextLoad) {
    if (url.split("?")[0] !== target) return nextLoad(url, context);
    const source = readFileSync(new URL(target), "utf8");
    if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
    const mark = `import { appendFileSync as k3roMark } from "node:fs"; k3roMark(${JSON.stringify(marks)}, "child ${name}\\n");\n`;
    return { format: "module", shortCircuit: true, source: mark + stripTypeScriptTypes(source.replace(from, () => to), { mode: "transform" }) };
  },
});
