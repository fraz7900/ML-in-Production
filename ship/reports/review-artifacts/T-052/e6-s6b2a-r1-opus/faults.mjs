// Question 8: one planted fault at a time in this worktree, the slice's tests, then the file as it was. node faults.mjs a b c
// PROOF=<check file> runs a check of mine instead, as proof that a fault which the tests let through was loaded.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const erase = `${backend}/src/safety/erase`;
const REPORT = ["report"], LOOP = ["report", "loop-all", "loop"];

const FAULTS = {
  // S6b2a1, `erase check` and the moved pieces.
  a1: [REPORT, "report.ts", "a call that a room holds is late", "`${friendCallSql} AND ${callFreeSql}`, ERASE_LATE_HOURS", "friendCallSql, ERASE_LATE_HOURS"],
  a2: [REPORT, "report.ts", "an account of the check is due 2 days too late (its day, not 48 h before)", "AND a.erased_at IS NULL AND ${dueForProfileEraseSql(\"a\")}`", "AND a.erased_at IS NULL AND ${deletedAtSql(\"a\")} <= statement_timestamp() - interval '720 hours'`"],
  a3: [REPORT, "report.ts", "due= of consents counts pairs that are not due", "due: duePairSql(\"f\", consentEraseWorkSql(\"f\"))", "due: `${endedForGoodAtSql(\"f\")} IS NOT NULL AND ${consentEraseWorkSql(\"f\")}`"],
  a4: [REPORT, "report.ts", "due= and the oldest of requests are always nothing", "due: dueForRequestEraseSql(\"r\"), at: \"r.expires_at\"", "due: \"false\", at: \"NULL::timestamptz\""],
  a5: [REPORT, "report.ts", "due= of profiles counts erased ones too", "due: dueProfileSql(\"a\"), at", "due: dueForProfileEraseSql(\"a\"), at"],
  a6: [LOOP, "all-queues.ts", "a pair is late for the word and for check by its due time, not after 60 hours", "${lateSince(endedForGoodAtSql(friendship), hours)}", "${dueForChatEraseSql(friendship)}"],
  a7: [REPORT, "report.ts", "the friendships that can go are those that have work left", "AND ${bareNowSql(\"f\")}`);\n  const accounts", "AND NOT ${bareNowSql(\"f\")}`);\n  const accounts"],
  // S6b2a2, `erase dry-run`.
  b1: [REPORT, "report.ts", "requests, consents, calls and profiles are counted to the stored line, only chats to the next", ["dueForRequestEraseSql(\"r\", COUNTED_TO)", "duePairSql(\"f\", consentEraseWorkSql(\"f\"), COUNTED_TO)", "duePairSql(\"f\", friendCallSql, COUNTED_TO)", "dueProfileSql(\"a\", COUNTED_TO)"], ["dueForRequestEraseSql(\"r\")", "duePairSql(\"f\", consentEraseWorkSql(\"f\"))", "duePairSql(\"f\", friendCallSql)", "dueProfileSql(\"a\")"]],
  b2: [REPORT, "report.ts", "a finished account is one whose profile is erased, whatever is left", "const finished = await rows(\"accounts a\", accountDoneSql(\"a\"));", "const finished = await rows(\"accounts a\", accountEraseWorkSql(\"a\"));"],
  b3: [REPORT, "report.ts", "one table of the consents is forgotten", "of consentEraseList.tables)", "of consentEraseList.tables.slice(1))"],
  b4: [["report", "last-step-finish"], "last-step.ts", "the stamp and the dry run forget the receipt's hash", "  receiptHashLeftSql(account),\n].join", "].join"],
  b5: [REPORT, "report.ts", "participants of a held call are counted as going", "`p.call_id IN (${going})`", "`p.call_id IN (SELECT c.id FROM ${PAIR_CALLS} WHERE ${duePairSql(\"f\", friendCallSql, COUNTED_TO)})`"],
  b6: [REPORT, "report.ts", "the clock waits is never said", "(${waitsForClockSql(\"clock_timestamp()\")}) AS waiting_for_clock FROM", "false AS waiting_for_clock FROM"],
};

for (const name of process.argv.slice(2)) {
  const [tests, file, what, from, to] = FAULTS[name];
  const path = `${erase}/${file}`, whole = readFileSync(path, "utf8");
  const froms = [from].flat(), tos = [to].flat();
  let text = whole;
  froms.forEach((part, i) => {
    if (text.split(part).length !== 2) throw new Error(`${name}: the text is there ${text.split(part).length - 1} times: ${part}`);
    text = text.replace(part, () => tos[i]);
  });
  let out = "", red = false;
  try {
    writeFileSync(path, text);
    out = execFileSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
      ...(process.env.PROOF ? ["--config", "../../../../data/t052-s6b2a-o/vitest.config.ts", process.env.PROOF]
        : tests.map((test) => `src/safety/erase/${test}.test.ts`))], { cwd: backend, env: process.env, encoding: "utf8", timeout: 200_000, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    red = true; out = `${error.stdout ?? ""}${error.stderr ?? ""}${error.code === "ETIMEDOUT" ? "\nTIMED OUT" : ""}`;
  } finally { writeFileSync(path, whole); }
  const lines = [...new Set(out.split("\n").filter((line) => /^\s+×|TIMED OUT|Tests  |AssertionError|SyntaxError|syntax error|ReferenceError/.test(line)).map((line) => line.trim().slice(0, 190)))];
  console.log(`${red ? "RED  " : "GREEN"} ${name} ${file}: ${what}\n   ${lines.slice(0, 12).join("\n   ")}`);
}
