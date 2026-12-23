// Deliberate faults, in memory only. Run from projects/yaarian/services/backend:
//   MUT=<name> ../../node_modules/.bin/vitest run src/calls-must-end.test.ts --config <this file> --configLoader native
//     --no-cache --fsModuleCache=false --maxWorkers=1
// Each fault throws if its text is not found, and says when it was really used.
import { readFileSync } from "node:fs";

const LOOP = "/calls/must-end.ts";
const FAULTS = {
  none: [],
  onePage: [[LOOP, "while (listed === BATCH && !stop.aborted) {", "if (!stop.aborted) {"]],
  noStopBetween: [[LOOP, "while (listed === BATCH && !stop.aborted) {", "while (listed === BATCH) {"]],
  noStopInPage: [[LOOP, "if (stop.aborted) break;", ""]],
  overlap: [[LOOP, "running ??= pass()", "running = pass()"]],
  parallel: [[LOOP, "for (const { id } of rows) {", "await Promise.all(rows.map(async ({ id }) => {"],
    [LOOP, "if (stop.aborted) break;", "if (stop.aborted) return;"],
    [LOOP, "a held row comes again in the next pass\n        }\n      }", "a held row\n        }\n      }))"]],
  listSwallowed: [[LOOP, "await services.pool.query<MustEnd>(MUST_END, [after, null]);",
    "await services.pool.query<MustEnd>(MUST_END, [after, null]).catch(() => ({ rows: [] as MustEnd[] }));"]],
  firstFailureStops: [[LOOP, "if (!rowLocked(error)) failure = error;", "if (!rowLocked(error)) throw error;"]],
  heldIsFailure: [[LOOP, "if (!rowLocked(error)) failure = error;", "failure = error;"]],
  retryHeld: [[LOOP, "        after = id;\n", ""], [LOOP, "await endOne(services, id);", "await endOne(services, id); after = id;"]],
  keepCursor: [[LOOP, "  return async () => {\n", "  let after = \"\";\n  return async () => {\n"], [LOOP, "    let after = \"\";\n", ""]],
  stalePerson: [[LOOP, "id: string): Promise<void> => change", "id: string, oldBy: string | null): Promise<void> => change"],
    [LOOP, "by: found.by", "by: oldBy"], [LOOP, "for (const { id }", "for (const { id, by }"],
    [LOOP, "await endOne(services, id);", "await endOne(services, id, by);"]],
  // For the forced orders in calls-end-races.
  swapped: [["/calls-end-races.test.ts", "place === \"before\" ? [act, loop] : [loop, act]", "place === \"before\" ? [loop, act] : [act, loop]"]],
  skipLocked: [["/calls/routes.ts", "state IN ('ringing','accepted')) FOR UPDATE\", [id, live]", "state IN ('ringing','accepted')) FOR UPDATE SKIP LOCKED\", [id, live]"]],
  noRowLock: [["/calls/routes.ts", "state IN ('ringing','accepted')) FOR UPDATE\", [id, live]", "state IN ('ringing','accepted'))\", [id, live]"]],
  otherTimeout: [[LOOP, "LOCK_TIMEOUT_MS = 250", "LOCK_TIMEOUT_MS = 260"]],
};
const name = process.env.MUT ?? "none";
const fault = FAULTS[name];
if (!fault) throw new Error(`no such fault: ${name}`);
const probe = process.env.PROBE;

export default {
  plugins: [{
    name: "fault", enforce: "pre",
    transform(code, id) {
      let out = code;
      for (const [file, from, to] of fault) {
        if (!id.endsWith(file)) continue;
        if (!out.includes(from)) throw new Error(`fault ${name}: text not found in ${file}: ${from}`);
        out = out.replace(from, () => to);
        console.log(`FAULT ${name} used in ${file}`);
      }
      // My own cases, put at the end of the suite's describe block.
      if (probe && id.endsWith("/calls-must-end.test.ts")) {
        const end = out.lastIndexOf("});");
        out = out.slice(0, end) + readFileSync(probe, "utf8") + out.slice(end);
      }
      return out === code ? undefined : out;
    },
  }],
};
