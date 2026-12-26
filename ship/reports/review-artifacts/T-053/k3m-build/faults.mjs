import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3m");
const MARKS = path.join(DATA, "marks.txt");
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(MARKS, "");

const VITEST_CONFIG = path.join(DATA, "vitest.fault.config.mjs");
fs.writeFileSync(
  VITEST_CONFIG,
  `import path from "node:path";
import { defineConfig } from "${path.join(YAARIAN, "node_modules/vitest/dist/config.js")}";
export default defineConfig({
  root: ${JSON.stringify(YAARIAN)},
  test: {
    environment: "node",
    include: ["services/backend/src/staff/*.test.ts"],
    maxWorkers: 1,
    fileParallelism: false,
    experimental: { fsModuleCache: false },
  },
});
`,
);

const mark = (name) =>
  `import("node:fs").then((m)=>m.appendFileSync(${JSON.stringify(MARKS)}, ${JSON.stringify(name + "\n")})).catch(()=>{}); `;

const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";
const TERMINAL = "projects/yaarian/services/backend/src/staff/terminal.ts";
const MAIN = "projects/yaarian/services/backend/src/staff/main.ts";

const FAULTS = [
  {
    name: "enter-keeps-found",
    file: MENU,
    find: `const afterEnter = (notice: DecisionOutcome): DecisionOutcome => ({ happened: notice.happened, found: [] });`,
    replace: `const afterEnter = (notice: DecisionOutcome): DecisionOutcome => { ${mark("enter-keeps-found")} return notice; };`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "393: empty Enter drops the found bio state",
  },
  {
    name: "enter-drops-happened",
    file: MENU,
    find: `const afterEnter = (notice: DecisionOutcome): DecisionOutcome => ({ happened: notice.happened, found: [] });`,
    replace: `const afterEnter = (notice: DecisionOutcome): DecisionOutcome => { ${mark("enter-drops-happened")} return { happened: [], found: [] }; };`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "393: empty Enter drops the found bio state",
  },
  {
    name: "bars-keeps-found",
    file: MENU,
    find: `    if (!choice) {\n      notice = afterEnter(notice);\n      continue;\n    }\n    notice = EMPTY_NOTICE;\n    if (choice === "b") return "";\n    if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.total) page += 1;`,
    replace: `    if (!choice) {\n      ${mark("bars-keeps-found")}\n      continue;\n    }\n    notice = EMPTY_NOTICE;\n    if (choice === "b") return "";\n    if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.total) page += 1;`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "393: empty Enter in bars list drops",
  },
  {
    name: "decline-no-reread",
    file: MENU,
    find: `      if ("declined" in nextOpened) {\n        // Re-read the current report without a second open_report line (F-T-053-754 / F-T-055-394).\n        notice = happenedOnly(nextOpened.declined);\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue;\n      }`,
    replace: `      if ("declined" in nextOpened) {\n        ${mark("decline-no-reread")}\n        notice = happenedOnly(nextOpened.declined);\n        continue;\n      }`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "754/394: declining another report re-reads",
  },
  {
    name: "decline-second-open-log",
    file: MENU,
    find: `      if ("declined" in nextOpened) {\n        // Re-read the current report without a second open_report line (F-T-053-754 / F-T-055-394).\n        notice = happenedOnly(nextOpened.declined);\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue;\n      }`,
    replace: `      if ("declined" in nextOpened) {\n        ${mark("decline-second-open-log")}\n        notice = happenedOnly(nextOpened.declined);\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: true });\n        continue;\n      }`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "754/394: declining another report re-reads",
  },
  {
    name: "fg-replays-non-replayable",
    file: TERMINAL,
    find: `    if (!lastLinesReplayable && (lastLines.length > 0 || (waiting && width() !== questionWidth))) {`,
    replace: `    ${mark("fg-replays-non-replayable")}\n    if (waiting && width() !== questionWidth) {`,
    test: "services/backend/src/staff/k3m-terminal.test.ts",
    filter: "752/392: same-width fg on an open report",
  },
  {
    name: "fg-accepts-confirmed-word",
    file: TERMINAL,
    find: `    if (!lastLinesReplayable && (lastLines.length > 0 || (waiting && width() !== questionWidth))) {\n      questionWidth = 0;`,
    replace: `    if (!lastLinesReplayable && (lastLines.length > 0 || (waiting && width() !== questionWidth))) {\n      ${mark("fg-accepts-confirmed-word")}`,
    test: "services/backend/src/staff/k3m-terminal.test.ts",
    filter: "752/392: same-width fg at empty confirmation",
  },
  {
    name: "code-lost-after-fg",
    file: MENU,
    find: `  terminal.print([\n    \`Invitation code (valid \${INVITE_DAYS} days):\`,\n    formatCode(code),\n    "Write it down or send it now. It is not shown again.",\n  ], { replay: true });`,
    replace: `  ${mark("code-lost-after-fg")}\n  terminal.print([\n    \`Invitation code (valid \${INVITE_DAYS} days):\`,\n    formatCode(code),\n    "Write it down or send it now. It is not shown again.",\n  ]);`,
    test: "services/backend/src/staff/k3m-terminal.test.ts",
    filter: "752: code page replays after fg",
  },
  {
    name: "closed-meanwhile-promises-code",
    file: MENU,
    find: `  return \`\${closed} Nothing was done. \${CLOSED_RETRY}\`;`,
    replace: `  ${mark("closed-meanwhile-promises-code")}\n  return \`\${closed} Nothing was done. Look up the same handle in Somebody lost their phone and type code.\`;`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "750: closedMeanwhile never promises type code",
  },
  {
    name: "final-line-promises-code",
    file: MAIN,
    find: `  already_closed: \`That account was closed already. Nothing was done. \${LINKED_AGAIN}\`,`,
    replace: `  already_closed: "That account was closed already. Nothing was done. Look up the same handle in Somebody lost their phone and type code.",`,
    extraMarkFile: MENU,
    extraMarkFind: `  session.onDecision?.("already_closed");`,
    extraMarkReplace: `  ${mark("final-line-promises-code")} session.onDecision?.("already_closed");`,
    test: "services/backend/src/staff/k3m-terminal.test.ts",
    filter: "750/751: Ctrl-C final line never promises type code",
  },
  {
    name: "753-early-code-page",
    file: MENU,
    find: `  terminal.print([\n    \`Invitation code (valid \${INVITE_DAYS} days):\`,\n    formatCode(code),\n    "Write it down or send it now. It is not shown again.",\n  ], { replay: true });`,
    replace: `  ${mark("753-early-code-page")}\n  terminal.print([code]);\n  terminal.clear();\n  terminal.print([\n    \`Invitation code (valid \${INVITE_DAYS} days):\`,\n    formatCode(code),\n    "Write it down or send it now. It is not shown again.",\n  ], { replay: true });`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "753: the actual invitation code appears exactly once",
  },
  {
    name: "753-raw-repeat-after-enter",
    file: MENU,
    find: `  terminal.clear();\n  return rememberOnly(state, unseen === "code_unseen" ? "A code was made."`,
    replace: `  terminal.clear();\n  ${mark("753-raw-repeat-after-enter")}\n  terminal.print([code]);\n  return rememberOnly(state, unseen === "code_unseen" ? "A code was made."`,
    test: "services/backend/src/staff/k3m-rule.test.ts",
    filter: "753: the actual invitation code appears exactly once",
  },
];

const rows = [];
for (const f of FAULTS) {
  const orig = fs.readFileSync(f.file, "utf8");
  if (!orig.includes(f.find)) throw new Error(`Pattern not found for ${f.name} in ${f.file}`);
  const origExtra = f.extraMarkFile ? fs.readFileSync(f.extraMarkFile, "utf8") : null;
  if (f.extraMarkFile && !origExtra.includes(f.extraMarkFind)) throw new Error(`Extra mark pattern not found for ${f.name}`);
  const beforeMarks = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean).length;
  try {
    fs.writeFileSync(f.file, orig.replace(f.find, f.replace));
    if (f.extraMarkFile) {
      fs.writeFileSync(f.extraMarkFile, origExtra.replace(f.extraMarkFind, f.extraMarkReplace));
    }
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
    const afterLines = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean);
    const loaded = afterLines.slice(beforeMarks).includes(f.name);
    const status = exit !== 0 ? "RED" : "GREEN";
    rows.push(`${f.name}\t${status}\t${f.filter}\t${loaded}`);
    console.log(`${f.name}: ${status} (loaded=${loaded})`);
  } finally {
    fs.writeFileSync(f.file, orig);
    if (f.extraMarkFile) fs.writeFileSync(f.extraMarkFile, origExtra);
  }
}

fs.writeFileSync(path.join(DATA, "fault-results.tsv"), "fault\tresult\ttest\tloaded\n" + rows.join("\n") + "\n");
console.log("DONE");
