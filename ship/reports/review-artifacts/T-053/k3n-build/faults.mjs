import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3n");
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

const DECISIONS = "projects/yaarian/services/backend/src/staff/decisions.ts";
const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";
const REPORT = "projects/yaarian/services/backend/src/staff/report.ts";
const CODES = "projects/yaarian/services/backend/src/staff/codes.ts";

const FAULTS = [
  {
    name: "780-no-code-dropped",
    file: DECISIONS,
    find: `  const kept = isLost\n    ? [heading, "No code was made. Look the handle up again in Somebody lost their phone."]\n    : [heading];`,
    replace: `  ${mark("780-no-code-dropped")}\n  const kept = [heading];`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "780: lost closing reply keeps no-code fact once on every page \\(closed\\)",
  },
  {
    name: "781-joined-invite-outcome",
    file: MENU,
    find: `  return {\n    shown: [...lead ? [lead] : [], state, kept],\n    kept: [...lead ? [lead] : [], kept],\n  };`,
    replace: `  ${mark("781-joined-invite-outcome")}\n  return shownKept(\`\${prefix}\${full}\`, \`\${prefix}\${kept}\`);`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "781: after close and refused code \\(living\\)",
  },
  {
    name: "761-own-line-keeps-done",
    file: MENU,
    find: `      if (line.own) session.onDecision?.("idle");`,
    replace: `      if (line.own) { ${mark("761-own-line-keeps-done")} }`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "761: after a lift that was done",
  },
  {
    name: "435-bio-now-tense",
    file: DECISIONS,
    find: `    return outcomeOf([ANSWERS.changed, \`When it was read, the bio \${fresh.bio === "" ? "was empty" : "had other text"}.\`], [ANSWERS.changed]);`,
    replace: `    ${mark("435-bio-now-tense")}\n    return outcomeOf([ANSWERS.changed, \`Now the bio \${fresh.bio === "" ? "is empty" : "has other text"}.\`], [ANSWERS.changed]);`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "435: bio changed between refusal",
  },
  {
    name: "760-person-now-tense",
    file: DECISIONS,
    find: `    return \`Right after that, the person was \${now.view.status}.\${detail.length ? \` \${detail.join(" ")}\` : ""}\${hint}\`;`,
    replace: `    ${mark("760-person-now-tense")}\n    return \`Now the person is \${now.view.status}.\${detail.length ? \` \${detail.join(" ")}\` : ""}\${hint}\`;`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "760: a person's standing beside a fresh report page",
  },
  {
    name: "785-sticky-not-folded",
    file: MENU,
    find: `    if (state.sticky && notice.shown.length > 0) {\n      notice = { shown: notice.shown, kept: [state.sticky, ...notice.kept] };\n    }`,
    replace: `    ${mark("785-sticky-not-folded")}`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "785: decision stays beside could not be shown across Enters \\(fail once\\)",
  },
  {
    name: "782-wrong-report-reread",
    file: MENU,
    find: `        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue;`,
    replace: `        ${mark("782-wrong-report-reread")}\n        answer = await readReport(pool, reader, nextId, { confirmed: true, logOpen: false });\n        continue;`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "782: after declining another report",
  },
  {
    name: "lostRetry",
    file: DECISIONS,
    find: `  const heading = \`\${isLost ? "It is not known whether it was closed." : ANSWERS.unsure} Look again in a minute.\`;`,
    replace: `  ${mark("lostRetry")}\n  const heading = isLost ? "It is not known whether it was closed." : ANSWERS.unsure;`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "lostRetry and openOnEnter",
  },
  {
    name: "openOnEnter",
    file: MENU,
    find: `      if (!typed) {\n        notice = afterEnter(state, notice);\n        decisionOnThisReport = false;\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });\n        continue screen;\n      }`,
    replace: `      if (!typed) {\n        ${mark("openOnEnter")}\n        notice = afterEnter(state, notice);\n        decisionOnThisReport = false;\n        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: true });\n        continue screen;\n      }`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "lostRetry and openOnEnter",
  },
  {
    name: "768a-closing-not-in-decisions",
    file: REPORT,
    find: `'close_account'`,
    replace: `'never_close_account'`,
    extraMarkFile: REPORT,
    extraMarkFind: `export async function readReport(`,
    extraMarkReplace: `export async function readReport(`,
    markAtTop: true,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "768 \\(a\\):",
  },
  {
    name: "768b-refused-code-is-unsure",
    file: CODES,
    find: `  let wrote = false;`,
    replace: `  ${mark("768b-refused-code-is-unsure")}\n  let wrote = true;`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "768 \\(b\\):",
  },
];

const rows = [];
for (const f of FAULTS) {
  const orig = fs.readFileSync(f.file, "utf8");
  if (!orig.includes(f.find)) throw new Error(`Pattern not found for ${f.name} in ${f.file}`);
  const before = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean).length;
  try {
    let next = orig.replace(f.find, f.replace);
    if (f.markAtTop) next = `${mark(f.name)}\n${next}`;
    fs.writeFileSync(f.file, next);
    let exit = 0;
    try {
      execFileSync(
        "node",
        ["node_modules/vitest/vitest.mjs", "run", "--config", VITEST_CONFIG, f.test, "-t", f.filter],
        { cwd: YAARIAN, env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_k3n_test" }, encoding: "utf8", stdio: "pipe", timeout: 60_000 },
      );
    } catch (e) {
      exit = e.status ?? 1;
    }
    const after = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean);
    const loaded = after.slice(before).includes(f.name);
    const status = exit !== 0 ? "RED" : "GREEN";
    rows.push(`${f.name}\t${status}\t${loaded}`);
    console.log(`${f.name}: ${status} (loaded=${loaded})`);
  } finally {
    fs.writeFileSync(f.file, orig);
  }
}

fs.writeFileSync(path.join(DATA, "fault-results.tsv"), "fault\tresult\tloaded\n" + rows.join("\n") + "\n");
console.log("DONE");
