// One fault at a time, put into the source while it is loaded. A text that is not there exactly once stops the run, and a
// mark in marks.txt says that the changed file was really loaded.
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";

const START = "        smallClean = startSmallClean(maintenancePool, logging.warnNotice);\n";
const GUARD = "      if (!closeRequested) {\n        mustEnd = startMustEnd(maintenanceServices, () => logging.warnNotice(\"call_must_end_failed\"));\n" + START + "        eraseLoop?.start();\n      }\n";
const BOTH = "    const closedJobs = await Promise.allSettled([smallClean?.close(), eraseLoop?.close()]);\n";
export const FAULTS = {
  "small-not-started": ["app.ts", START, ""],
  "erase-not-started": ["app.ts", "        eraseLoop?.start();\n", ""],
  "erase-not-closed": ["app.ts", BOTH, "    const closedJobs = await Promise.allSettled([smallClean?.close()]);\n"],
  "small-not-closed": ["app.ts", BOTH, "    const closedJobs = await Promise.allSettled([eraseLoop?.close()]);\n"],
  "one-after-the-other": ["app.ts", BOTH, "    const closedJobs: PromiseSettledResult<void>[] = []; await smallClean?.close(); await eraseLoop?.close();\n"],
  "close-error-swallowed": ["app.ts", "      if (job.status === \"rejected\") throw job.reason;\n", ""],
  "late-start": ["app.ts", GUARD, GUARD.replace(START, "").replace("        eraseLoop?.start();\n", "") + START + "        eraseLoop?.start();\n"],
  "erase-word-missing": ["logging.ts", "  ...ERASE_LOG_WORDS,\n", ""],
  "small-word-missing": ["logging.ts", "  \"small_clean_failed\",\n", ""],
  "wall-clock": ["logging.ts", "const now = performance.now();", "const now = Date.now();"],
  "wide-exists": ["lock-sites.ts", "\\bEXISTS\\s*\\(\\s*SELECT\\s+1\\s+FROM\\s+account_erasures\\s+WHERE\\s+account_id\\s*=\\s*\\$\\d+\\s*\\)", "\\b(?:EXISTS|IN)\\s*\\(\\s*SELECT\\s+\\w+\\s+FROM\\s+account_erasures[^)]*\\)"],
};
export function plugin(name) {
  const fault = FAULTS[name];
  if (!fault) throw new Error(`no fault ${name}`);
  const [file, from, to] = fault;
  const at = resolve(import.meta.dirname, "../../projects/yaarian/services/backend/src", file);
  return { name: "j5o-fault", enforce: "pre", transform(code, id) {
    if (id.split("?")[0] !== at) return null;
    if (code.split(from).length !== 2) throw new Error(`fault ${name}: its text is there ${code.split(from).length - 1} times`);
    appendFileSync(resolve(import.meta.dirname, "marks.txt"), `${name} loaded in ${file}\n`);
    return { code: code.replace(from, () => to), map: null };
  } };
}
