import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3l");
const MARKS = path.join(DATA, "marks.txt");
const VITEST_CONFIG = path.join(DATA, "vitest.fault.config.mjs");
const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";
const mark = `import("node:fs").then((m)=>m.appendFileSync(${JSON.stringify(MARKS)}, "decision-flag-kept-on-enter\\n")).catch(()=>{}); `;
const find = `      if (!typed) {\n        decisionOnThisReport = false;\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`;
const replace = `      if (!typed) {\n        ${mark}\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`;

const orig = fs.readFileSync(MENU, "utf8");
if (!orig.includes(find)) throw new Error("Pattern not found");
const before = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean).length;
try {
  fs.writeFileSync(MENU, orig.replace(find, replace));
  let exit = 0;
  try {
    execFileSync(
      "node",
      ["node_modules/vitest/vitest.mjs", "run", "--config", VITEST_CONFIG, "services/backend/src/staff/k3l-fresh.test.ts", "-t", "failed re-read on empty Enter after a decision"],
      { cwd: YAARIAN, env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_k3l_test" }, encoding: "utf8", stdio: "pipe", timeout: 60_000 },
    );
  } catch (e) {
    exit = e.status ?? 1;
  }
  const after = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean);
  console.log(`decision-flag-kept-on-enter: ${exit !== 0 ? "RED" : "GREEN"} (loaded=${after.slice(before).includes("decision-flag-kept-on-enter")})`);
} finally {
  fs.writeFileSync(MENU, orig);
}
