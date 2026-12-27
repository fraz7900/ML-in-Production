import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const YAARIAN = path.join(ROOT, "projects/yaarian");
const DATA = path.join(ROOT, "data/k3o");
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

const CODES = "projects/yaarian/services/backend/src/staff/codes.ts";
const DECISIONS = "projects/yaarian/services/backend/src/staff/decisions.ts";
const MENU = "projects/yaarian/services/backend/src/staff/menu.ts";

const FAULTS = [
  {
    name: "old768b",
    file: CODES,
    find: `      const code = await createInvitation(db, days * DAY_SECONDS, target);`,
    replace: `      ${mark("old768b")}\n      wrote = true;\n      const code = await createInvitation(db, days * DAY_SECONDS, target);`,
    test: "services/backend/src/staff/k3o-once.test.ts",
    filter: "791:",
  },
  {
    name: "ownHint",
    file: DECISIONS,
    find: `    ? [heading, "No code was made. Look the handle up again in Somebody lost their phone."]`,
    replace: `    ? [heading, (${mark("ownHint")} "No code was made.")]`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "780: lost closing reply keeps no-code fact once on every page \\(active\\)",
  },
  {
    name: "ownBan",
    file: MENU,
    find: `const INVITE_KEPT: Partial<Record<keyof typeof INVITE_ERRORS, string>> = {\n  barred: "No code was made.",`,
    replace: `const INVITE_KEPT: Partial<Record<keyof typeof INVITE_ERRORS, string>> = {\n  barred: (() => { ${mark("ownBan")} return "That account is suspended or banned. No code was made."; })(),`,
    test: "services/backend/src/staff/k3n-repro.test.ts",
    filter: "781: after close and refused code \\(barred\\)",
  },
  {
    name: "790-old-line-148",
    file: MENU,
    find: `  if (found.answer !== "shown") return wordOutcome(found.answer);\n  state.sticky = "";`,
    replace: `  if (found.answer !== "shown") return wordOutcome(found.answer);\n  if (state.sticky) { ${mark("790-old-line-148")} terminal.print([state.sticky]); }\n  state.sticky = "";`,
    test: "services/backend/src/staff/k3o-once.test.ts",
    filter: "790: lost closing reply followed by lookup",
  },
  {
    name: "792-old-what-is-true-now",
    file: DECISIONS,
    find: `  if (now.answer !== "shown") return \`What was true then could not be read. Look again before doing anything.\${hint}\`;`,
    replace: `  if (now.answer !== "shown") { ${mark("792-old-what-is-true-now")} return \`What is true now cannot be read. Look again before doing anything.\${hint}\`; }`,
    test: "services/backend/src/staff/k3o-once.test.ts",
    filter: "792:",
  },
  {
    name: "450-old-no-longer-has-account",
    file: DECISIONS,
    find: `      return \`That account was closed or deleted.\${hint}\`;`,
    replace: `      ${mark("450-old-no-longer-has-account")}\n      return \`The person no longer has an account.\${hint}\`;`,
    test: "services/backend/src/staff/k3o-once.test.ts",
    filter: "450:",
  },
];

const rows = [];
for (const f of FAULTS) {
  const orig = fs.readFileSync(f.file, "utf8");
  if (!orig.includes(f.find)) throw new Error(`Pattern not found for ${f.name} in ${f.file}`);
  const before = fs.readFileSync(MARKS, "utf8").split("\n").filter(Boolean).length;
  try {
    fs.writeFileSync(f.file, orig.replace(f.find, f.replace));
    let exit = 0;
    try {
      execFileSync(
        "node",
        ["node_modules/vitest/vitest.mjs", "run", "--config", VITEST_CONFIG, f.test, "-t", f.filter],
        { cwd: YAARIAN, env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_k3o_test" }, stdio: "pipe", timeout: 60_000 },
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
