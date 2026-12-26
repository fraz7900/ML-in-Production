import { execSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.cwd());
const backend = resolve(root, "projects/yaarian/services/backend");
const markFile = resolve(root, "data/f6d/fault.mark");

const faults = [
  {
    name: "mark never moves (catch)",
    file: "src/safety/erase/loop.ts",
    find: "          mark = { ended: candidate.ended, id: candidate.id };\n          break;",
    replace: `          require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");\n          break;`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "moves the mark when a step throws",
  },
  {
    name: "mark loses microseconds",
    file: "src/safety/erase/loop.ts",
    find: "          mark = { ended: candidate.ended, id: candidate.id };\n          break;",
    replace: `          require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");\n          mark = { ended: candidate.ended.slice(0, 19) + "Z", id: candidate.id };\n          break;`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "moves the mark when a step throws",
  },
  {
    name: "same ended: >= repeats marked pair",
    file: "src/safety/erase/loop.ts",
    find: "CASE WHEN (${ended}, f.id) > ($1::timestamptz, $2::text)",
    replace: "CASE WHEN (${ended}, f.id) >= ($1::timestamptz, $2::text)",
    test: "src/safety/erase/f6d.test.ts",
    grep: "visits all due pairs with same ended",
    markInCode: {
      find: "if (mark) {",
      replace: `if (mark) { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "same ended: omit f.id from comparison",
    file: "src/safety/erase/loop.ts",
    find: "CASE WHEN (${ended}, f.id) > ($1::timestamptz, $2::text)",
    replace: "CASE WHEN ${ended} > $1::timestamptz",
    test: "src/safety/erase/f6d.test.ts",
    grep: "visits all due pairs with same ended",
    markInCode: {
      find: "if (mark) {",
      replace: `if (mark) { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "COMMIT without SET LOCAL statement_timeout",
    file: "src/db.ts",
    find: "    if (deadline !== undefined) {\n      const rem = remainingMs()!;",
    replace: `    if (false && deadline !== undefined) {\n      const rem = remainingMs()!;`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "sends SET LOCAL statement_timeout before COMMIT",
    markInCode: {
      find: "async function commit(result?: T) {",
      replace: `async function commit(result?: T) { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "SET LOCAL statement_timeout also without option",
    file: "src/db.ts",
    find: "    if (deadline !== undefined) {\n      const rem = remainingMs()!;",
    replace: `    if (true) {\n      require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");\n      const rem = remainingMs() ?? 1000;`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "sends SET LOCAL statement_timeout before COMMIT",
  },
  {
    name: "check uses old count (ended_at < line)",
    file: "src/safety/erase/main.ts",
    find: "(SELECT count(*)::int FROM pending WHERE is_due) AS due,",
    replace: "(SELECT count(*)::int FROM pending WHERE ended_at < (SELECT line FROM erase_line WHERE id = 1)) AS due,",
    test: "src/safety/erase/f6d.test.ts",
    grep: "750: check and dry-run",
    markInCode: {
      find: 'if (parsed.command === "check") {',
      replace: `if (parsed.command === "check") { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "dry-run uses old count (ended < line)",
    file: "src/safety/erase/main.ts",
    find: "         WHERE f.chat_erased_at IS NULL\n           AND ${dueForChatEraseSql(\"f\")}",
    replace: "         WHERE f.chat_erased_at IS NULL\n           AND ${ended} < (SELECT line FROM erase_line WHERE id = 1)",
    test: "src/safety/erase/f6d.test.ts",
    grep: "750: check and dry-run",
    markInCode: {
      find: 'if (parsed.command === "dry-run") {',
      replace: `if (parsed.command === "dry-run") { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "CLI accepts missing ERASING in staging",
    file: "src/safety/erase/main.ts",
    find: 'if (config.erasingSettingMissing) throw Object.assign(new Error(), { startupCode: "erasing_setting_required" });',
    replace: `/* fault: skip erasingSettingMissing */`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "751: CLI exits 1",
    rebuild: true,
    markInCode: {
      find: "config = readConfig();",
      replace: `config = readConfig(); require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "753: age check removed from dueForChatEraseSql",
    file: "src/safety/erase/ended.ts",
    find: "return `(${ended} < ${eraseLineSql} AND ${ended} <= statement_timestamp() - interval '48 hours')`;",
    replace: `require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit"); return \`(\${ended} < \${eraseLineSql})\`;`,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "753:",
  },
  {
    name: "570: eraseChatStep without transactionTimeoutMs",
    file: "src/safety/erase/chat-step.ts",
    find: "const TX_OPTIONS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS };",
    replace: "const TX_OPTIONS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS };",
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "570:",
    markInCode: {
      find: "export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> {",
      replace: `export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit");`,
    },
  },
  {
    name: "538: endedForGoodAtSql drops account_b.closed_at",
    file: "src/safety/erase/ended.ts",
    find: "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n",
    replace: "",
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
    markInCode: {
      find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
      replace: `export const endedForGoodAtSql = (friendship: string): string => { require("node:fs").writeFileSync(${JSON.stringify(markFile)}, "hit"); return \`LEAST(`,
    },
    extraClose: true,
  },
];

// Use ESM-safe fs import via dynamic helper (writeSync through globalThis? No, add import at top!).
const rows = [];
for (const f of faults) {
  const full = resolve(backend, f.file);
  const orig = readFileSync(full, "utf8");
  if (!orig.includes(f.find)) {
    rows.push(`| ${f.name} | ${f.file} | SKIPPED (find text not matched) | — | — |`);
    continue;
  }
  if (existsSync(markFile)) unlinkSync(markFile);
  let patched = orig.replace(f.find, f.replace);
  if (f.markInCode) {
    if (!patched.includes(f.markInCode.find)) {
      rows.push(`| ${f.name} | ${f.file} | SKIPPED (mark anchor missing) | — | — |`);
      continue;
    }
    patched = patched.replace(f.markInCode.find, f.markInCode.replace);
  }
  if (f.extraClose) {
    patched = patched.replace(")`;", ")`; };");
  }
  // Replace require("node:fs").writeFileSync with ESM import!
  if (patched.includes('require("node:fs").writeFileSync')) {
    patched = `import { writeFileSync as __faultMark } from "node:fs";\n` + patched.replaceAll('require("node:fs").writeFileSync', "__faultMark");
  }
  let status = "GREEN (not caught)";
  let loaded = "NO";
  let msg = "";
  try {
    writeFileSync(full, patched, "utf8");
    if (f.rebuild) {
      execSync("npm run build:server", { cwd: backend, stdio: "pipe" });
    }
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
    if (f.rebuild) {
      execSync("npm run build:server", { cwd: backend, stdio: "pipe" });
    }
    if (existsSync(markFile)) unlinkSync(markFile);
  }
  rows.push(`| ${f.name} | ${f.file} | ${loaded} | ${status} | ${msg} |`);
  console.log(`${status} [loaded=${loaded}] ${f.name}`);
}

const table = [
  "| Fault | File | Loaded (mark) | Test result | Message |",
  "|---|---|---|---|---|",
  ...rows,
].join("\n");
writeFileSync(resolve(root, "data/f6d/faults-table.md"), table + "\n", "utf8");
console.log("\nWrote data/f6d/faults-table.md");
