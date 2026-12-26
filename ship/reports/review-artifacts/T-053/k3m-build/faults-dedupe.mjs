import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3m");
const MARKS = path.join(DATA, "marks.txt");
const VITEST_CONFIG = path.join(DATA, "vitest.fault.config.mjs");
const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";

const mark = (name) =>
  `import("node:fs").then((m)=>m.appendFileSync(${JSON.stringify(MARKS)}, ${JSON.stringify(name + "\n")})).catch(()=>{}); `;

const FAULTS = [
  {
    name: "kept-now-always-kept",
    file: MENU,
    find: `const keptNow = (state: MenuState, notice: DecisionOutcome): string[] => state.sticky ? [] : notice.kept;`,
    replace: `const keptNow = (_state: MenuState, notice: DecisionOutcome): string[] => { ${mark("kept-now-always-kept")} return notice.kept; };`,
    test: "services/backend/src/staff/k3m-sorting.test.ts",
    filter: "no duplicate: plain code then two Enters",
  },
  {
    name: "kept-now-always-empty",
    file: MENU,
    find: `const keptNow = (state: MenuState, notice: DecisionOutcome): string[] => state.sticky ? [] : notice.kept;`,
    replace: `const keptNow = (_state: MenuState, _notice: DecisionOutcome): string[] => { ${mark("kept-now-always-empty")} return []; };`,
    test: "services/backend/src/staff/k3m-sorting.test.ts",
    filter: "no duplicate: 'Done.' stays exactly once after two Enters",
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
