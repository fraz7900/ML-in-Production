// Loaded with --import by bin/node: plants the fault named in child-fault.txt in the command that a terminal test starts.
import { appendFileSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

import faults from "./faults.mjs";

const name = readFileSync(new URL("child-fault.txt", import.meta.url), "utf8").trim();
const [at, from, to, nth = 0] = faults[name] ?? [];
const target = at && new URL(`../../projects/yaarian/services/backend/src/${at}`, import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    if (url.split("?")[0] !== target) return nextLoad(url, context);
    const parts = readFileSync(new URL(target), "utf8").split(from);
    if (parts.length < nth + 2) throw new Error(`fault ${name} does not fit`);
    appendFileSync(new URL("marks.txt", import.meta.url), `CHILD ${name}\n`);
    const source = `${parts.slice(0, nth + 1).join(from)}${to}${parts.slice(nth + 1).join(from)}`;
    return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(source, { mode: "transform" }) };
  },
});
