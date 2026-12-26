import { execSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.cwd());
const backend = resolve(root, "projects/yaarian/services/backend");
const markFile = resolve(root, "data/f6d/fault.mark");

const faults = [
  {
    name: "753: age check removed from dueForChatEraseSql",
    file: "src/safety/erase/ended.ts",
    find: "return `(${ended} < ${eraseLineSql} AND ${ended} <= statement_timestamp() - interval '48 hours')`;",
    replace: `__faultMark(${JSON.stringify(markFile)}, "hit"); return \`(\${ended} < \${eraseLineSql})\`;`,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "753:",
  },
  {
    name: "570: eraseChatStep without transactionTimeoutMs",
    file: "src/safety/erase/chat-step.ts",
    find: "const TX_OPTIONS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS };",
    replace: "const TX_OPTIONS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS };",
    markInCode: {
      find: "export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> {",
      replace: `export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> { __faultMark(${JSON.stringify(markFile)}, "hit");`,
    },
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "570:",
  },
  {
    name: "538: endedForGoodAtSql drops account_b.closed_at",
    file: "src/safety/erase/ended.ts",
    find: "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n",
    replace: "",
    markInCode: {
      find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
      replace: `export const endedForGoodAtSql = (friendship: string): string => (__faultMark(${JSON.stringify(markFile)}, "hit"), \`LEAST(`,
    },
    closeParen: true,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
  },
];

for (const f of faults) {
  const full = resolve(backend, f.file);
  const orig = readFileSync(full, "utf8");
  if (existsSync(markFile)) unlinkSync(markFile);
  let patched = `import { writeFileSync as __faultMark } from "node:fs";\n` + orig.replace(f.find, f.replace);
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
