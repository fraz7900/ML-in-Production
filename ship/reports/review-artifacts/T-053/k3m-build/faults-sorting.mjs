import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3m");
const MARKS = path.join(DATA, "marks.txt");
const VITEST_CONFIG = path.join(DATA, "vitest.fault.config.mjs");
const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";
const DECISIONS = "projects/yaarian/services/backend/src/staff/decisions.ts";

const mark = (name) =>
  `import("node:fs").then((m)=>m.appendFileSync(${JSON.stringify(MARKS)}, ${JSON.stringify(name + "\n")})).catch(()=>{}); `;

const FAULTS = [
  {
    name: "kept-equals-shown",
    file: MENU,
    find: `const afterEnter = (notice: DecisionOutcome): DecisionOutcome => ({ shown: notice.kept, kept: notice.kept });`,
    replace: `const afterEnter = (notice: DecisionOutcome): DecisionOutcome => { ${mark("kept-equals-shown")} return { shown: notice.shown, kept: notice.shown }; };`,
    test: "services/backend/src/staff/k3m-sorting.test.ts",
    filter: "\\(a\\) ban lifted before Enter",
  },
  {
    name: "sticky-takes-shown",
    file: DECISIONS,
    find: `const outcomeOf = (shown: string[], kept: string[] = shown): DecisionOutcome => ({ shown, kept });`,
    replace: `const outcomeOf = (shown: string[], _kept: string[] = shown): DecisionOutcome => { ${mark("sticky-takes-shown")} return { shown, kept: shown }; };`,
    test: "services/backend/src/staff/k3m-sorting.test.ts",
    filter: "\\(b\\) already-closed report",
  },
  {
    name: "bars-done-lost-on-enter",
    file: MENU,
    find: `  if (state.lastState === "done" || state.lastState === "not_known" || state.lastState.startsWith("closed_")) {\n    state.sticky = notice.kept.join(" ");\n    return { shown: notice.shown.filter((line) => !notice.kept.includes(line)), kept: notice.kept };\n  }`,
    replace: `  if (state.lastState === "done" || state.lastState === "not_known" || state.lastState.startsWith("closed_")) {\n    ${mark("bars-done-lost-on-enter")}\n    state.sticky = notice.kept.join(" ");\n    return { shown: notice.shown.filter((line) => !notice.kept.includes(line)), kept: [] };\n  }`,
    test: "services/backend/src/staff/k3m-sorting.test.ts",
    filter: "\\(d\\) in force now",
  },
];

for (const f of FAULTS) {
  const orig = fs.readFileSync(f.file, "utf8");
  if (!orig.includes(f.find)) throw new Error(`Pattern not found: ${f.name}`);
  const before = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean).length;
  try {
    fs.writeFileSync(f.file, orig.replace(f.find, f.replace));
    let exit = 0;
    try {
      execFileSync(
        "node",
        ["node_modules/vitest/vitest.mjs", "run", "--config", VITEST_CONFIG, f.test, "-t", f.filter],
        { cwd: YAARIAN, env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_k3m_test" }, encoding: "utf8", stdio: "pipe", timeout: 60_000 },
      );
    } catch (e) {
      exit = e.status ?? 1;
    }
    const after = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean);
    console.log(`${f.name}: ${exit !== 0 ? "RED" : "GREEN"} (loaded=${after.slice(before).includes(f.name)})`);
  } finally {
    fs.writeFileSync(f.file, orig);
  }
}
