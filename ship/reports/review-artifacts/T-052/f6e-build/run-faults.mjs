import { execSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.cwd());
const backend = resolve(root, "projects/yaarian/services/backend");
const markFile = resolve(root, "data/f6e/fault.mark");

const faults = [
  {
    name: "SET CONSTRAINTS ALL IMMEDIATE left out",
    file: "src/db.ts",
    find: '        await query("SET CONSTRAINTS ALL IMMEDIATE");',
    replace: `        __faultMark(${JSON.stringify(markFile)}, "hit");`,
    test: "src/safety/erase/f6e.test.ts",
    grep: "578:",
  },
  {
    name: "SET CONSTRAINTS ALL IMMEDIATE also without option",
    file: "src/db.ts",
    find: "    if (deadline !== undefined) {\n      // The final write of COMMIT itself cannot be limited by the server; run deferred work here first (F-T-052-578).\n      if (remainingMs()! <= 0) {",
    replace: `    if (true) {\n      __faultMark(${JSON.stringify(markFile)}, "hit");\n      if ((remainingMs() ?? 1) <= 0) {`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "578: runs SET CONSTRAINTS",
  },
  {
    name: "SET CONSTRAINTS ALL IMMEDIATE without server limit",
    file: "src/db.ts",
    find: '        await query("SET CONSTRAINTS ALL IMMEDIATE");',
    replace: `        __faultMark(${JSON.stringify(markFile)}, "hit");\n        await runRaw({ text: "SET CONSTRAINTS ALL IMMEDIATE" }, 10_000);`,
    test: "src/safety/erase/f6e.test.ts",
    grep: "578:",
  },
  {
    name: "no ROLLBACK after SET CONSTRAINTS failure",
    file: "src/db.ts",
    find: "        if (!expiry && !discard) await rollbackBeforeCommit();",
    replace: `        __faultMark(${JSON.stringify(markFile)}, "hit");`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "releases client exactly once",
  },
  {
    name: "mark uses ::text again",
    file: "src/safety/erase/loop.ts",
    find: "const endedText = `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')`;",
    replace: `const endedText = \`(\${ended})::text\`; __faultMark(${JSON.stringify(markFile)}, "hit");`,
    test: "src/safety/erase/f6e.test.ts",
    grep: "780:",
  },
  {
    name: "mark cuts off microseconds",
    file: "src/safety/erase/loop.ts",
    find: "const endedText = `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')`;",
    replace: `const endedText = \`to_char((\${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')\`; __faultMark(${JSON.stringify(markFile)}, "hit");`,
    test: "src/safety/erase/f6e.test.ts",
    grep: "780:",
  },
  {
    name: "mark omits trailing Z",
    file: "src/safety/erase/loop.ts",
    find: "const endedText = `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')`;",
    replace: `const endedText = \`to_char((\${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')\`; __faultMark(${JSON.stringify(markFile)}, "hit");`,
    test: "src/safety/erase/f6e.test.ts",
    grep: "780:",
  },
  {
    name: "753: age test missing in first list only",
    file: "src/safety/erase/loop.ts",
    find: "       WHERE f.chat_erased_at IS NULL\n         AND ${dueForChatEraseSql(\"f\")}\n       ORDER BY ${ended} ASC, f.id ASC",
    replace: `       WHERE f.chat_erased_at IS NULL\n         AND \${ended} < (SELECT line FROM erase_line WHERE id = 1)\n       ORDER BY \${ended} ASC, f.id ASC`,
    markInCode: {
      find: "const endedText =",
      replace: `__faultMark(${JSON.stringify(markFile)}, "hit"); const endedText =`,
    },
    test: "src/safety/erase/f6e.test.ts",
    grep: "753:",
  },
  {
    name: "570: <= against line in last UPDATE only",
    file: "src/safety/erase/chat-step.ts",
    find: "       WHERE f.id = $1\n         AND f.chat_erased_at IS NULL\n         AND ${dueForChatEraseSql(\"f\")}\n         AND NOT EXISTS",
    replace: `       WHERE f.id = $1\n         AND f.chat_erased_at IS NULL\n         AND ((LEAST(f.removed_at, (SELECT a.closed_at FROM accounts a WHERE a.id = f.account_a), (SELECT a.closed_at FROM accounts a WHERE a.id = f.account_b), (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = f.account_a), (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = f.account_b))) <= (SELECT line FROM erase_line WHERE id = 1) AND (LEAST(f.removed_at, (SELECT a.closed_at FROM accounts a WHERE a.id = f.account_a), (SELECT a.closed_at FROM accounts a WHERE a.id = f.account_b), (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = f.account_a), (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = f.account_b))) <= statement_timestamp() - interval '48 hours')\n         AND NOT EXISTS`,
    markInCode: {
      find: "export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> {",
      replace: `export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> { __faultMark(${JSON.stringify(markFile)}, "hit");`,
    },
    test: "src/safety/erase/f6e.test.ts",
    grep: "570:",
  },
  {
    name: "782: no ROLLBACK after late answer",
    file: "src/db.ts",
    find: "      if (rem !== undefined && rem <= 0) {\n        if (inCommitCheck) await rollbackBeforeCommit();\n        expireNow();\n      }",
    replace: `      if (rem !== undefined && rem <= 0) {\n        __faultMark(${JSON.stringify(markFile)}, "hit");\n        expireNow();\n      }`,
    test: "src/safety/erase/f6e.test.ts",
    grep: "782:",
  },
];

const rows = [];
for (const f of faults) {
  const full = resolve(backend, f.file);
  const orig = readFileSync(full, "utf8");
  if (!orig.includes(f.find)) {
    rows.push(`| ${f.name} | ${f.file} | SKIPPED (find mismatch) | — | — |`);
    console.log(`SKIPPED ${f.name}`);
    continue;
  }
  if (existsSync(markFile)) unlinkSync(markFile);
  let patched = `import { writeFileSync as __faultMark } from "node:fs";\n` + orig.replace(f.find, f.replace);
  if (f.markInCode) patched = patched.replace(f.markInCode.find, f.markInCode.replace);
  let status = "GREEN (not caught)";
  let loaded = "NO";
  let msg = "";
  try {
    writeFileSync(full, patched, "utf8");
    execSync(
      `YAARIAN_TEST_DATABASE=yaarian_f6e_test node ../../node_modules/vitest/vitest.mjs run --no-fsModuleCache --maxWorkers=1 ${f.test} -t "${f.grep}"`,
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
  rows.push(`| ${f.name} | ${f.file} | ${loaded} | ${status} | ${msg} |`);
  console.log(`${status} [loaded=${loaded}] ${f.name}`);
}

const body = [
  "# F6e: two exact repairs after F6d (T-052 E6)",
  "",
  "Branch: `agent/T-052-f6e-two-points` from `2250a4c2df6d8f6726d46b54df65d4dc79ce2e03`.",
  "",
  "## Changes",
  "- **578 (`src/db.ts`)**: replaced the pre-`COMMIT` `SET LOCAL statement_timeout` block with `SET CONSTRAINTS ALL IMMEDIATE` executed through the capped `query()` of `transact` when `transactionTimeoutMs` is set. If remaining time is exhausted, `query()` fails, or a late answer arrives during commit check, `ROLLBACK` runs before `COMMIT` (never sending `COMMIT`), the client is released exactly once, and the original error reaches the caller. Zero extra statements without `transactionTimeoutMs`. One comment line notes that the final write of `COMMIT` itself cannot be limited by the server.",
  "- **780 (`src/safety/erase/loop.ts`)**: replaced `${ended}::text` with `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')` in one shared expression for both queries.",
  "- **Tests (`src/safety/erase/f6e.test.ts`, `src/safety/erase/f6d.test.ts`)**: red-first commit `132f4b0c` proves 578 (existing row lock + `pg_blocking_pids`, freed before 1,350 ms with old value preserved) and 780 (`SQL, MDY / Asia/Shanghai` and `Postgres, DMY / Asia/Kolkata`, page of 2, 5 failing pairs + healthy 6th), plus 782, 753 (first list), and 570 (exact line equality). Replaced only the first part of the 578 test in `f6d.test.ts` (781).",
  "",
  "## Planted Faults (`--no-fsModuleCache`, proven loaded via mark file)",
  "",
  "| Fault | File | Loaded (mark) | Test result | Message |",
  "|---|---|---|---|---|",
  ...rows,
  "",
].join("\n");
writeFileSync(resolve(root, "data/f6e/pr-body.md"), body, "utf8");
console.log("\nWrote data/f6e/pr-body.md");
