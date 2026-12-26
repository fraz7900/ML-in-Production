// For tests that start src/staff/main.ts as a process of its own: the same fault, planted while node loads the file.
// The name of the fault stands in fault-now.json, since those tests give their child nothing but PATH.
import { appendFileSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { FAULTS } from "./faults.mjs";
const { name, log } = JSON.parse(readFileSync(new URL("fault-now.json", import.meta.url), "utf8"));
const edits = FAULTS[name]?.edits ?? [];
registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    const path = url.split("?")[0];
    const mine = edits.filter(([file]) => path.endsWith(`/services/backend/src/${file}`));
    if (mine.length === 0 || !loaded.source) return loaded;
    let source = typeof loaded.source === "string" ? loaded.source : Buffer.from(loaded.source).toString("utf8");
    let fits = true;
    for (const [, from, to] of mine) {
      if (source.split(from).length !== 2) fits = false;
      else source = source.replace(from, () => to);
    }
    appendFileSync(log, `${fits ? "CHILD-APPLIED" : "CHILD-DOES-NOT-FIT"} ${name} ${path.slice(-24)}\n`);
    if (!fits) appendFileSync(`${log}.source`, source);
    return fits ? { ...loaded, source } : loaded;
  },
});
