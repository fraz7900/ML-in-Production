import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3l");
const MARKS = path.join(DATA, "marks.txt");
const VITEST_CONFIG = path.join(DATA, "vitest.fault.config.mjs");
const TERMINAL = "projects/yaarian/services/backend/src/staff/terminal.ts";

const mark = (name) =>
  `import("node:fs").then((m)=>m.appendFileSync(${JSON.stringify(MARKS)}, ${JSON.stringify(name + "\n")})).catch(()=>{}); `;

const FAULTS = [
  {
    name: "width-not-kept",
    file: TERMINAL,
    find: `    print: (lines) => { lastLines = lines; lastLinesWidth = width(); output.write(\`\${lines.join("\\n")}\\n\`); },`,
    replace: `    print: (lines) => { ${mark("width-not-kept")} lastLines = lines; output.write(\`\${lines.join("\\n")}\\n\`); },`,
    extraFind: `    const currentWidth = width();`,
    extraReplace: `    const currentWidth = width(); lastLinesWidth = currentWidth;`,
    test: "services/backend/src/staff/k3l-terminal.test.ts",
    filter: "741/390: resume report after reflow",
  },
  {
    name: "width-only-for-confirmed-words",
    file: TERMINAL,
    find: `    if ((waiting && currentWidth !== questionWidth) || (lastLines.length > 0 && currentWidth !== lastLinesWidth)) {`,
    replace: `    ${mark("width-only-for-confirmed-words")}\n    if (waiting && currentWidth !== questionWidth) {`,
    test: "services/backend/src/staff/k3l-terminal.test.ts",
    filter: "741/390: resume report after reflow",
  },
];

for (const f of FAULTS) {
  const orig = fs.readFileSync(f.file, "utf8");
  if (!orig.includes(f.find)) throw new Error(`Pattern not found: ${f.name}`);
  const beforeMarks = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean).length;
  try {
    let next = orig.replace(f.find, f.replace);
    if (f.extraFind) {
      if (!next.includes(f.extraFind)) throw new Error(`Extra pattern not found: ${f.name}`);
      next = next.replace(f.extraFind, f.extraReplace);
    }
    fs.writeFileSync(f.file, next);
    let exit = 0;
    try {
      execFileSync(
        "node",
        ["node_modules/vitest/vitest.mjs", "run", "--config", VITEST_CONFIG, f.test, "-t", f.filter],
        {
          cwd: YAARIAN,
          env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_k3l_test" },
          encoding: "utf8",
          stdio: "pipe",
          timeout: 60_000,
        },
      );
    } catch (e) {
      exit = e.status ?? 1;
    }
    const afterLines = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean);
    const loaded = afterLines.slice(beforeMarks).includes(f.name);
    console.log(`${f.name}: ${exit !== 0 ? "RED" : "GREEN"} (loaded=${loaded})`);
  } finally {
    fs.writeFileSync(f.file, orig);
  }
}
