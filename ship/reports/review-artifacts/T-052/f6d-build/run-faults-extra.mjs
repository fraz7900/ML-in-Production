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
    find: "  ${friendship}.removed_at,\n",
    replace: "",
    markInCode: {
      find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
      replace: `export const endedForGoodAtSql = (friendship: string): string => (__faultMark(${JSON.stringify(markFile)}, "hit"), \`LEAST(`,
    },
    closeParen: true,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
  },
  {
    name: "538: endedForGoodAtSql drops account_a.closed_at",
    file: "src/safety/erase/ended.ts",
    find: "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),\n",
    replace: "",
    markInCode: {
      find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
      replace: `export const endedForGoodAtSql = (friendship: string): string => (__faultMark(${JSON.stringify(markFile)}, "hit"), \`LEAST(`,
    },
    closeParen: true,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
  },
  {
    name: "538: endedForGoodAtSql drops account_a asked_at",
    file: "src/safety/erase/ended.ts",
    find: "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a),\n",
    replace: "",
    markInCode: {
      find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
      replace: `export const endedForGoodAtSql = (friendship: string): string => (__faultMark(${JSON.stringify(markFile)}, "hit"), \`LEAST(`,
    },
    closeParen: true,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
  },
  {
    name: "538: endedForGoodAtSql drops account_b asked_at",
    file: "src/safety/erase/ended.ts",
    find: "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b)\n",
    replace: "  NULL\n",
    markInCode: {
      find: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
      replace: `export const endedForGoodAtSql = (friendship: string): string => (__faultMark(${JSON.stringify(markFile)}, "hit"), \`LEAST(`,
    },
    closeParen: true,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "538:",
  },
  {
    name: "570: <= changed to < in dueForChatEraseSql",
    file: "src/safety/erase/ended.ts",
    find: "return `(${ended} < ${eraseLineSql} AND ${ended} <= statement_timestamp() - interval '48 hours')`;",
    replace: `__faultMark(${JSON.stringify(markFile)}, "hit"); return \`(\${ended} < \${eraseLineSql} AND \${ended} < statement_timestamp() - interval '48 hours')\`;`,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "570:",
  },
  {
    name: "753: age test missing ONLY in the list",
    file: "src/safety/erase/loop.ts",
    find: "       WHERE f.chat_erased_at IS NULL\n         AND ${dueForChatEraseSql(\"f\")}\n       ORDER BY ${ended} ASC, f.id ASC",
    replace: `       WHERE f.chat_erased_at IS NULL\n         AND \${ended} < (SELECT line FROM erase_line WHERE id = 1)\n       ORDER BY \${ended} ASC, f.id ASC`,
    markInCode: {
      find: "async function dueCandidates(): Promise<Array<{ id: string; ended: string }>> {",
      replace: `async function dueCandidates(): Promise<Array<{ id: string; ended: string }>> { __faultMark(${JSON.stringify(markFile)}, "hit");`,
    },
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "753:",
  },
  {
    name: "753: age test missing ONLY in the first count",
    file: "src/safety/erase/chat-step.ts",
    find: "       WHERE m.friendship_id = $1\n         AND f.chat_erased_at IS NULL\n         AND ${dueForChatEraseSql(\"f\")}`,\n      [friendshipId],\n    );\n    return { deleted, remaining: left?.c ?? 0 };",
    replace: `       WHERE m.friendship_id = $1\n         AND f.chat_erased_at IS NULL\`,\n      [friendshipId],\n    );\n    __faultMark(${JSON.stringify(markFile)}, "hit");\n    return { deleted, remaining: left?.c ?? 0 };`,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "753:",
  },
  {
    name: "564: report INSERT drops evidence_text",
    file: "src/safety/routes.ts",
    find: "        now, new Date(now.getTime() + config.REPORT_RETENTION_DAYS * DAY_MS), evidence?.text, evidence?.sent_at]);",
    replace: `        now, new Date(now.getTime() + config.REPORT_RETENTION_DAYS * DAY_MS), null, evidence?.sent_at]); __faultMark(${JSON.stringify(markFile)}, "hit");`,
    test: "src/safety/erase/f6d-guards.test.ts",
    grep: "564:",
  },
  {
    name: "ROLLBACK after SET before COMMIT fails -> release healthy",
    file: "src/db.ts",
    find: "    } catch (rbError) {\n      markDiscard(rbError);\n    }",
    replace: `    } catch {\n      __faultMark(${JSON.stringify(markFile)}, "hit");\n    }`,
    test: "src/safety/erase/f6d.test.ts",
    grep: "releases client exactly once",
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
  rows.push(`| ${f.name} | ${f.file} | ${loaded} | ${status} | ${msg} |`);
  console.log(`${status} [loaded=${loaded}] ${f.name}`);
}

writeFileSync(resolve(root, "data/f6d/faults-extra.md"), rows.join("\n") + "\n", "utf8");
