import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const backend = "../../projects/yaarian/services/backend/src/";
const faults = [
  {
    test: "case 1: D is suspended", file: "safety/erase/ended.ts",
    from: "  ${friendship}.removed_at,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),",
    to: "  ${friendship}.removed_at,\n  (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n"
      + "  (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_a),\n"
      + "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),",
  },
  {
    test: "case 2:", file: "safety/erase/ended.ts",
    from: "SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}",
    to: "SELECT LEAST(e.asked_at, (SELECT a.barred_at FROM accounts a WHERE a.id = e.account_id)) "
      + "FROM account_erasures e WHERE e.account_id = ${friendship}",
    matches: 2,
  },
  {
    test: "case 3:", file: "safety/erase/ended.ts",
    from: "  ${friendship}.removed_at,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${other}),",
    to: "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${other}),",
  },
  {
    test: "case 4: the last update", file: "safety/erase/chat-step.ts",
    from: "         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)\n",
    to: "",
  },
  {
    test: "case 5: report", file: "safety/routes.ts",
    from: "evidence?.text, evidence?.sent_at",
    to: "null, evidence?.sent_at",
  },
  {
    test: "case 6: a 25-hour rollback", file: "safety/erase/ended.ts",
    from: '"(SELECT line FROM erase_line WHERE id = 1)"',
    to: '"(statement_timestamp() - interval \'48 hours\')"',
  },
  {
    test: "case 7:", file: "safety/erase/loop.ts",
    from: "const CANDIDATE_LIMIT = 500;",
    to: "const CANDIDATE_LIMIT = 1;",
  },
  {
    test: "case 8:", file: "friends.ts",
    from: 'if (friendship.removed_at || isBlocked || theirs !== "active")',
    to: 'if (theirs !== "active")',
  },
  {
    test: "case 9:", file: "safety/erase/chat-step.ts",
    from: "WHERE m.id = victim.id",
    to: "WHERE true",
  },
  {
    test: "case 10:", file: "safety/erase/loop.ts",
    from: 'if (options.mode !== "chats" || stopped) return;',
    to: "if (stopped) return;",
  },
  {
    test: "case 1: (D deletes has|staff close|D deletes while suspended)", file: "safety/erase/ended.ts",
    from: "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a),\n"
      + "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b)",
    to: "  NULL",
    failed: "D deletes while suspended",
  },
  {
    test: "case 1: (D deletes has|staff close|same phone)", file: "safety/erase/ended.ts",
    from: "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),\n"
      + "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n",
    to: "",
    failed: "same phone",
  },
];

function prove(number) {
  const fault = faults[number - 1];
  if (!fault) throw new Error(`Unknown F7 case ${number}`);
  const source = new URL(backend + fault.file, import.meta.url);
  const mark = new URL(`fault-${number}.loaded`, import.meta.url);
  const log = new URL(`fault-${number}.log`, import.meta.url);
  const original = readFileSync(source, "utf8");
  if (original.split(fault.from).length - 1 !== (fault.matches ?? 1)) {
    throw new Error(`Unexpected source at fault ${number} anchor`);
  }
  const proof = `F7 fault ${number} loaded\n`;
  writeFileSync(mark, "");
  let run;
  try {
    writeFileSync(source, original.replaceAll(fault.from, fault.to)
      + '\nimport { writeFileSync as f7Proof } from "node:fs";\n'
      + `f7Proof(${JSON.stringify(fileURLToPath(mark))}, ${JSON.stringify(proof)});\n`);
    run = spawnSync("bash", ["data/f7b/check.sh", "test", "-t", fault.test], { encoding: "utf8" });
  } finally {
    writeFileSync(source, original);
  }
  const output = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(log, output);
  if (run.status !== 1 || readFileSync(mark, "utf8") !== proof || !output.includes("AssertionError:")) {
    console.error(output);
    throw new Error(`F7 case ${number} has no assertion failure with a confirmed loaded fault`, { cause: run.error });
  }
  if (fault.failed && (!output.includes(`× F7 case 1: ${fault.failed}`) || !output.includes("2 passed"))) {
    console.error(output);
    throw new Error(`F7 fault ${number} did not isolate the ending with only one permanent timestamp`);
  }
  console.log(`F7 case ${number}: assertion failed, fault loaded, original restored`);
}

for (const number of process.argv.slice(2).map(Number)) prove(number);
