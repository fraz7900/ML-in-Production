import { execSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.cwd());
const backend = resolve(root, "projects/yaarian/services/backend");
const markFile = resolve(root, "data/f6d/fault.mark");

const faults = [
  {
    name: "mark also moves when budget expires mid-pair",
    file: "src/safety/erase/loop.ts",
    find: "          if (!stopped && now() - started < budgetMs) {\n            await pause(CHAT_ERASE_PAUSE_MS);\n          }",
    replace: `          __faultMark(${JSON.stringify(markFile)}, "hit");\n          mark = { ended: candidate.ended, id: candidate.id };\n          if (!stopped && now() - started < budgetMs) {\n            await pause(CHAT_ERASE_PAUSE_MS);\n          }`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "moves the mark when a step throws",
  },
  {
    name: "538: endedForGoodAtSql drops f.removed_at",
    file: "src/safety/erase/ended.ts",
    find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(\n  ${friendship}.removed_at,\n",
    replace: `export const endedForGoodAtSql = (friendship: string): string => (__faultMark(${JSON.stringify(markFile)}, "hit"), \`LEAST(\n`,
    closeParen: true,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
  },
  {
    name: "753: age test missing ONLY in the list",
    file: "src/safety/erase/loop.ts",
    findAll: "AND ${dueForChatEraseSql(\"f\")}",
    replaceAll: "AND ${ended} < (SELECT line FROM erase_line WHERE id = 1)",
    markInCode: {
      find: "async function dueCandidates(): Promise<Array<{ id: string; ended: string }>> {",
      replace: `async function dueCandidates(): Promise<Array<{ id: string; ended: string }>> { __faultMark(${JSON.stringify(markFile)}, "hit");`,
    },
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "753:",
  },
  {
    name: "564: report INSERT drops evidence_text",
    file: "src/safety/routes.ts",
    find: "      await db.query(`\n        INSERT INTO reports",
    replace: `      __faultMark(${JSON.stringify(markFile)}, "hit");\n      await db.query(\`\n        INSERT INTO reports`,
    find2: "        now, new Date(now.getTime() + config.REPORT_RETENTION_DAYS * DAY_MS), evidence?.text, evidence?.sent_at]);",
    replace2: "        now, new Date(now.getTime() + config.REPORT_RETENTION_DAYS * DAY_MS), null, evidence?.sent_at]);",
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "564:",
  },
];

for (const f of faults) {
  const full = resolve(backend, f.file);
  const orig = readFileSync(full, "utf8");
  if (existsSync(markFile)) unlinkSync(markFile);
  let patched = `import { writeFileSync as __faultMark } from "node:fs";\n` + orig;
  if (f.findAll) patched = patched.replaceAll(f.findAll, f.replaceAll);
  else patched = patched.replace(f.find, f.replace);
  if (f.find2) patched = patched.replace(f.find2, f.replace2);
  if (f.markInCode) patched = patched.replace(f.markInCode.find, f.markInCode.replace);
  if (f.closeParen) patched = patched.replace(")`;\n\n/** Scalar", ")`);\n\n/** Scalar");
  let status = "GREEN (not caught)";
  let loaded = "NO";
  let msg = "";
  try {
    writeFileSync(full, patched, "utf8");
    execSync(
      `YAARIAN_TEST_DATABASE=yaarian_f6d_test node ../../node_modules/vitest/vitest.mjs run --no-fsModuleCache --maxWorkers=1 ${f.test} -t "${f.grep}"`,
      { cwd: backend, stdio: "pipe", timeout: 60_000 },
    );
    loaded = existsSync(markFile) ? "YES" : "NO";
  } catch (err) {
    loaded = existsSync(markFile) ? "YES" : "NO";
    const out = String(err.stdout ?? "") + "\n" + String(err.stderr ?? "");
    const m = out.match(/(AssertionError[^\n]*|Error:[^\n]*|FAIL[^\n]*)/);
    msg = (m ? m[1] : "exited non-zero").replaceAll("|", "/").slice(0, 120);
    status = "RED";
  } finally {
    writeFileSync(full, orig, "utf8");
    if (existsSync(markFile)) unlinkSync(markFile);
  }
  console.log(`| ${f.name} | ${f.file} | ${loaded} | ${status} | ${msg} |`);
}
