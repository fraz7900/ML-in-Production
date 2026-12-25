import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { plant } from "./e2e-faults.cjs";
registerHooks({
  load(url, context, next) {
    if (!url.startsWith("file:") || !url.split("?")[0].endsWith(".ts")) return next(url, context);
    const file = fileURLToPath(url.split("?")[0]);
    const source = readFileSync(file, "utf8");
    const changed = plant(file, source);
    if (changed === source) return next(url, context);
    return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(changed, { mode: "transform" }) };
  },
});
