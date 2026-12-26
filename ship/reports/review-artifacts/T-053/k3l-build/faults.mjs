import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3l");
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

const syncMark = (name) =>
  `try{require("node:fs").appendFileSync(${JSON.stringify(MARKS)}, ${JSON.stringify(name + "\n")})}catch{}; `;

const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";
const TERMINAL = "projects/yaarian/services/backend/src/staff/terminal.ts";
const MAIN = "projects/yaarian/services/backend/src/staff/main.ts";

const DECISIONS = "projects/yaarian/services/backend/src/staff/decisions.ts";
const FAULTS = [
  {
    name: "no-reread-on-enter",
    file: MENU,
    find: `      if (!typed) {\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`,
    replace: `      if (!typed) {\n        ${mark("no-reread-on-enter")}\n        continue screen;\n      }`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "743: empty Enter on an open report reads again",
  },
  {
    name: "failed-read-draws-old-view",
    file: MENU,
    find: `      if (!typed) {\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`,
    replace: `      if (!typed) {\n        ${mark("failed-read-draws-old-view")}\n        const fresh = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        if (fresh.answer === "shown") answer = fresh;\n        continue screen;\n      }`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "743/390: a failed re-read on empty Enter",
  },
  {
    name: "second-open-report-log",
    file: MENU,
    find: `      if (!typed) {\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`,
    replace: `      if (!typed) {\n        ${mark("second-open-report-log")}\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: true });\n        continue screen;\n      }`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "743: empty Enter on an open report reads again",
  },
  {
    name: "notice-lost-on-enter",
    file: MENU,
    find: `      if (!typed) {\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`,
    replace: `      if (!typed) {\n        ${mark("notice-lost-on-enter")}\n        notice = [];\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "743: the notice below the report stays through one empty Enter",
  },
  {
    name: "changed-says-nothing-was-done",
    file: MENU,
    find: `  changed: "This person has had another account since. No code was made. Look the handle up again.",`,
    replace: `  changed: (() => { ${mark("changed-says-nothing-was-done")} return "This person has had another account since. Nothing was done. Look the handle up again."; })(),`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "740: changed-account refusal",
  },
  {
    name: "width-not-kept",
    file: TERMINAL,
    find: `    print: (lines) => { lastLines = lines; lastLinesWidth = width(); output.write(\`\${lines.join("\\n")}\\n\`); },`,
    replace: `    print: (lines) => { ${mark("width-not-kept")} lastLines = lines; output.write(\`\${lines.join("\\n")}\\n\`); },`,
    test: "services/backend/src/staff/k3l-terminal.test.ts",
    filter: "741/390: resume report after reflow",
  },
  {
    name: "width-only-for-confirmed-words",
    file: TERMINAL,
    find: `    if ((waiting && currentWidth !== questionWidth) || (lastLines.length > 0 && currentWidth !== lastLinesWidth)) {`,
    replace: `    if ((waiting && currentWidth !== questionWidth)) { ${mark("width-only-for-confirmed-words")}`,
    test: "services/backend/src/staff/k3l-terminal.test.ts",
    filter: "741/390: resume report after reflow",
  },
  {
    name: "new-last-line-missing",
    file: MAIN,
    find: `  already_closed_code_route: "That account is closed. Nothing was done. "\n    + "Look up the same handle in Somebody lost their phone and type code.",`,
    replace: `  already_closed_code_route: undefined,`,
    test: "services/backend/src/staff/k3l-terminal.test.ts",
    filter: "695: Ctrl-C after colleague closed account keeps the code route",
    extraMarkFile: MENU,
    extraMarkFind: `  if (canCode) session.onDecision?.("already_closed_code_route");`,
    extraMarkReplace: `  if (canCode) { ${mark("new-last-line-missing")} session.onDecision?.("already_closed_code_route"); }`,
  },
  {
    name: "new-last-line-when-newer-exists",
    file: MENU,
    find: `  const canCode = person.status === "closed" && person.newerStatus === null;\n  if (canCode) session.onDecision?.("already_closed_code_route");`,
    replace: `  const canCode = person.status === "closed" && person.newerStatus === null;\n  ${mark("new-last-line-when-newer-exists")} session.onDecision?.("already_closed_code_route");`,
    test: "services/backend/src/staff/k3l-terminal.test.ts",
    filter: "695: Ctrl-C after colleague closed account omits code route",
  },
  {
    name: "code-printed-after-enter",
    file: MENU,
    find: `  terminal.clear();\n  return remember(state, unseen === "code_unseen" ? "A code was made."`,
    replace: `  terminal.clear();\n  ${mark("code-printed-after-enter")}\n  terminal.print([formatCode(code)]);\n  return remember(state, unseen === "code_unseen" ? "A code was made."`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "742: prints the code exactly once",
  },
  {
    name: "wrong-invite-days-30",
    file: MENU,
    find: `const INVITE_DAYS = 14;`,
    replace: `const INVITE_DAYS = (() => { ${mark("wrong-invite-days-30")} return 30; })();`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "742: shows and stores 14 days",
  },
  {
    name: "plain-code-not-sticky",
    file: MENU,
    find: `  return remember(state, unseen === "code_unseen" ? "A code was made."`,
    replace: `  if (unseen === "code_unseen") { ${mark("plain-code-not-sticky")} return "A code was made."; }\n  return remember(state, unseen === "code_unseen" ? "A code was made."`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "742: keeps the plain code sentence across a failed reading",
  },
  {
    name: "391-no-now-deleted",
    file: DECISIONS,
    find: `    if (fresh.view.deletedByPerson || fresh.view.status === "closed") {\n      return \`The person no longer has an account.\${hint}\`;\n    }`,
    replace: `    if (fresh.view.deletedByPerson || fresh.view.status === "closed") {\n      ${mark("391-no-now-deleted")}\n      return hint.trim();\n    }`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "391: lost reply on emptying bio states the present state for a deleted account",
  },
  {
    name: "391-deny-live",
    file: DECISIONS,
    find: `    const state = fresh.view.bio === "" ? "is empty" : fresh.view.bio === about.seenBio ? "has the same text" : "has other text";\n    return \`Now the bio \${state}.\${hint}\`;`,
    replace: `    ${mark("391-deny-live")}\n    const state = fresh.view.bio === "" ? "is empty" : fresh.view.bio === about.seenBio ? "has the same text" : "has other text";\n    return \`Nothing was done. Now the bio \${state}.\${hint}\`;`,
    test: "services/backend/src/staff/k3l-fresh.test.ts",
    filter: "391: lost reply on emptying bio states the present state for a living account",
  },
];

const rows = [];
for (const f of FAULTS) {
  if (f.skip) {
    rows.push(`${f.name}\tSKIPPED\t${f.skip}\tfalse`);
    continue;
  }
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
        [
          "node_modules/vitest/vitest.mjs",
          "run",
          "--config",
          VITEST_CONFIG,
          f.test,
          "-t",
          f.filter,
        ],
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
