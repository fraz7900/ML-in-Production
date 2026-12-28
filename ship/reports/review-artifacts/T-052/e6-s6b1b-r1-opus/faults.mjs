// Questions 5 and 7: one planted fault at a time in this worktree, the tests, then the file as it was. node faults.mjs a b c
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const erase = `${backend}/src/safety/erase`;
const LOOP = ["loop-all", "loop", "queue"];

const FAULTS = {
  // My own faults in the new product code.
  a: [LOOP, "call-step.ts", "the room word also for a pair that is not due (a living friendship)", "\n  WHERE ${dueForChatEraseSql(\"f\")})`;\n\ntype Status", "\n  WHERE true)`;\n\ntype Status"],
  b: [LOOP, "call-step.ts", "one held call hides the pair's free calls from erase_late", "AND NOT (${roomWork.join(\" OR \")}))`;", "AND NOT (${roomWork.join(\" OR \")})) AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.friendship_id = ${friendship}.id AND (${roomWork.join(\" OR \")}))`;"],
  c: [LOOP, "all-queues.ts", "an account whose profile is erased is not late any more", "AND a.erased_at IS NULL\n    AND ${late", "AND a.profile_erased_at IS NULL\n    AND ${late"],
  d: [LOOP, "all-queues.ts", "a pair is late by its own end only, not by a deletion", "${late(endedForGoodAtSql(\"f\"), lateHours)}", "${late(\"f.removed_at\", lateHours)}"],
  e: [LOOP, "loop.ts", "a failed question ends the round of questions", "emit(word); } catch { emit(\"erase_failed\"); }", "emit(word); } catch { emit(\"erase_failed\"); return; }"],
  f: [LOOP, "call-step.ts", "the room word only for a call that is over: a live one that a room holds is silent", "ON c.id = w.id AND c.kind = 'friend' JOIN", "ON c.id = w.id AND c.kind = 'friend' AND c.state NOT IN ('ringing', 'accepted') JOIN"],
  g: [[...LOOP, "call-step"], "call-step.ts", "every inbox row holds a call, also a finished one (no filter)", "\" AND state = 'pending'\"]] as const", "\"\"]] as const"],
  // Another fault than the builder's for each finding that a new test closes.
  p1560: [["last-step", "last-step-finish"], "last-step.ts", "the bare step deletes every ready row of the pair's first person", "DELETE FROM friendships f WHERE f.id = $1 AND", "DELETE FROM friendships f WHERE f.account_a IN (SELECT account_a FROM friendships WHERE id = $1) AND"],
  q1560: [["last-step", "last-step-finish"], "last-step.ts", "the bare step deletes every ready row of either person", "DELETE FROM friendships f WHERE f.id = $1 AND", "DELETE FROM friendships f WHERE EXISTS (SELECT 1 FROM friendships g WHERE g.id = $1 AND (g.account_a IN (f.account_a, f.account_b) OR g.account_b IN (f.account_a, f.account_b))) AND"],
  p1581: [["last-step-finish"], "last-step.ts", "a friendship counts by its first person only", "([table, column]) => COUNTED", "([table, column]) => table === \"friendships\" && column === \"account_b\" ? \"false\" : COUNTED"],
  q1581: [["last-step-finish"], "last-step.ts", "a friendship counts by its second person only", "([table, column]) => COUNTED", "([table, column]) => table === \"friendships\" && column === \"account_a\" ? \"false\" : COUNTED"],
  p1680: [["call-step"], "call-step.ts", "the second try takes the key and gives it back too early: only the first try locks", "if (!await lockErasePair(db, friendshipId)) return", "if (batchSize > 1 && !await lockErasePair(db, friendshipId)) return"],
  p1721: [LOOP, "queue.ts", "a stop is seen only before the first kind", "if (turns.stopped()) return;\n        let list", "if (first && queue === queues[0] && turns.stopped()) return;\n        let list"],
  q1721: [LOOP, "queue.ts", "the mark moves by the last visit", "queue.drain ? !more : !list.seen.has(item.id)", "queue.drain ? !more : !more"],
  p1580: [["last-step-finish"], "../../auth/invitations.ts", "a linked code of anybody that ran out holds up every account", "WHERE i.after_account_id = ${account} AND i.expires_at <", "WHERE i.after_account_id IS NOT NULL AND ${account} IS NOT NULL AND i.expires_at <"],
};

const env = { ...process.env, DATABASE_URL: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian", DEPLOY_ENV: "test",
  YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_t052s6wo_test" };
for (const name of process.argv.slice(2)) {
  const [tests, file, what, from, to] = FAULTS[name];
  const path = `${erase}/${file}`, whole = readFileSync(path, "utf8");
  if (whole.split(from).length !== 2) throw new Error(`${name}: the text is there ${whole.split(from).length - 1} times`);
  let out = "", red = false;
  try {
    writeFileSync(path, whole.replace(from, () => to));
    out = execFileSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
      // SET=mine: my own checks instead, as the proof that a fault which the slice's tests let through was loaded.
      ...(process.env.SET === "mine" ? ["--config", "../../../../data/t052-s6b1b-o/vitest.config.ts", process.env.CHECK ?? "words.check.ts"]
        : tests.map((test) => `src/safety/erase/${test}.test.ts`))], { cwd: backend, env, encoding: "utf8", timeout: 200_000, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    red = true; out = `${error.stdout ?? ""}${error.stderr ?? ""}${error.code === "ETIMEDOUT" ? "\nTIMED OUT" : ""}`;
  } finally { writeFileSync(path, whole); }
  const lines = [...new Set(out.split("\n").filter((line) => /^\s+×|:there|:GONE|TIMED OUT|Tests  |AssertionError|SyntaxError|syntax error/.test(line)).map((line) => line.trim().slice(0, 190)))];
  console.log(`${red ? "RED  " : "GREEN"} ${name} ${file}: ${what}\n   ${lines.slice(0, 14).join("\n   ")}`);
}
