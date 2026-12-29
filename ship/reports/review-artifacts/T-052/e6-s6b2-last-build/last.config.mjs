// Scratch: plants the faults of the last correction (env FAULT) as files are loaded. No file under src/ is touched.
// Each fault is a list of [file, find, replace]; every find must stand in its file exactly once.
import { defineConfig } from "vitest/config";

const TEST = "/src/safety/erase/report.test.ts";
const REPORT = "/src/safety/erase/report.ts";
const PAUSE = "await new Promise((r) => setTimeout(r, 2_300));";

// The calls of the FIRST preview are judged at their own time; every later one is correct.
const FIRST_CALLS = [REPORT, "const going = ofPairs(callReadySql);",
  'const own = (globalThis.__previews = (globalThis.__previews ?? 0) + 1) === 1;\n  const going = own ? '
  + 'ofPairs(callReadySql).replaceAll("statement_timestamp()", "clock_timestamp()") : ofPairs(callReadySql);'];
const LATE_OBSERVER = [TEST, "running = start();", `running = start();\n        ${PAUSE}`];

const FAULTS = {
  // Point 2, on the old test (set, then a later clock) and on the new one (one time, then set).
  "pause-after-set-old": [[TEST, "await set(ahead);", `await set(ahead);\n      ${PAUSE}`]],
  "pause-after-set": [[TEST, "await set(hour);", `await set(hour);\n      ${PAUSE}`]],
  // Point 3: a wrong report and an observer that comes late.
  "first-calls-own-time-late-observer": [FIRST_CALLS, LATE_OBSERVER],
  "late-observer-alone": [LATE_OBSERVER],
};

const name = process.env.FAULT;
if (!FAULTS[name]) throw new Error(`no such fault: ${name}`);

export default defineConfig({
  plugins: [{
    name: "planted-fault",
    enforce: "pre",
    transform(code, id) {
      const mine = FAULTS[name].filter(([file]) => id.endsWith(file));
      if (!mine.length) return null;
      const planted = mine.reduce((text, [, find, replace]) => {
        if (text.split(find).length !== 2) throw new Error(`FAULT ${name}: target text not there exactly once`);
        return text.replace(find, () => replace);
      }, code);
      process.stdout.write(`FAULT LOADED ${name}\n`);
      return planted;
    },
  }],
  test: { testTimeout: 60_000, hookTimeout: 30_000 },
});
