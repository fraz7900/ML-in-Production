// Questions 5 and 7: one planted fault at a time in this worktree, the slice's tests, then the file as it was.
// node faults.mjs a b c   (cwd: the backend). Pattern of the S6b1b review's faults.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
const LOOP = ["src/safety/erase/loop-all", "src/safety/erase/loop"], WIRE = ["src/safety/erase/app-wiring", "src/safety/erase/f6b"];
const E = "src/safety/erase/";
const FAULTS = {
  // Six of my own (question 7).
  a: [LOOP, `${E}all-queues.ts`, "a pair is late only when its friendship was removed, not when an account was deleted",
    "`${endableFriendshipSql(friendship)} AND ${lateSince(", "`${endableFriendshipSql(friendship)} AND ${friendship}.removed_at IS NOT NULL AND ${lateSince("],
  b: [LOOP, `${E}all-queues.ts`, "an account whose profile is erased gets 48 hours more before it is late",
    "${lateSince(deletedAtSql(account), 720 - 24)}`", "${lateSince(`(${deletedAtSql(account)} + CASE WHEN ${account}.profile_erased_at IS NULL THEN interval '0' ELSE interval '48 hours' END)`, 720 - 24)}`"],
  c: [LOOP, `${E}call-step.ts`, "the room word for any removed pair, due or not",
    "WHERE ${dueForChatEraseSql(\"f\", line)}`;", "WHERE f.removed_at IS NOT NULL`;"],
  d: [LOOP, `${E}loop.ts`, "after a stop the questions with the word erase_late still go on",
    "      if (stopped) return;\n      try { if (await one(", "      if (stopped && word !== \"erase_late\") return;\n      try { if (await one("],
  e: [["src/config", ...LOOP, ...WIRE], "src/config.ts", "ERASING is trimmed and put in small letters: ' ALL ' switches everything on",
    "ERASING: z.enum([\"off\", \"chats\", \"all\"]).optional()", "ERASING: z.string().trim().toLowerCase().pipe(z.enum([\"off\", \"chats\", \"all\"])).optional()"],
  f: [["src/config", ...WIRE], "src/index.ts", "the real server starts without its maintenance: it never erases anything",
    "maintenance: true });", "maintenance: false });"],
  // For question 5: the clock-waits case, and a live call in the state ringing.
  g: [LOOP, `${E}loop.ts`, "no look at the stop before the first question",
    "    if (stopped) return; // before each question", "    // before each question"],
  h: [LOOP, `${E}call-step.ts`, "the room word is silent for a call that rings",
    "WHERE ${dueForChatEraseSql(\"f\", line)}`;", "WHERE c.state <> 'ringing' AND ${dueForChatEraseSql(\"f\", line)}`;"],
  i: [LOOP, `${E}call-step.ts`, "one held call makes all calls of its pair held",
    "WHERE ${friendCalls(`${friendship}.id`)} AND ${callFreeSql})`;", "WHERE ${friendCalls(`${friendship}.id`)} AND ${callFreeSql}) AND NOT EXISTS (SELECT 1 FROM calls d JOIN room_cleanup w ON w.call_id = d.id WHERE d.friendship_id = ${friendship}.id)`;"],
  j: [WIRE, "src/app.ts", "the server's end does not wait for the erasing loop",
    "Promise.allSettled([smallClean?.close(), eraseLoop?.close()])", "Promise.allSettled([smallClean?.close(), void eraseLoop?.close()])"],
};

const env = { ...process.env, DATABASE_URL: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian", YAARIAN_TEST_DATABASE: "yaarian_t052s6b2bo_test" };
for (const name of process.argv.slice(2)) {
  const [tests, file, what, from, to] = FAULTS[name];
  const path = `${backend}/${file}`, whole = readFileSync(path, "utf8");
  if (whole.split(from).length !== 2) throw new Error(`${name}: the text is there ${whole.split(from).length - 1} times`);
  let out = "", red = false;
  try {
    writeFileSync(path, whole.replace(from, () => to));
    out = execFileSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
      // SET=mine: my own checks instead, as the proof that a fault which the slice's tests let through was loaded.
      ...(process.env.SET === "mine" ? ["--config", "../../../../data/t052-s6b2b-o/vitest.config.mjs", name === "e" ? "settings" : "rings"] : tests)],
      { cwd: backend, env, encoding: "utf8", timeout: 240_000, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    red = true; out = `${error.stdout ?? ""}${error.stderr ?? ""}${error.code === "ETIMEDOUT" ? "\nTIMED OUT" : ""}`;
  } finally { writeFileSync(path, whole); }
  const lines = [...new Set(out.split("\n").filter((line) => /^\s+×|FAIL|TIMED OUT|Tests  |AssertionError|SyntaxError|syntax error|rror:/.test(line)).map((line) => line.trim().slice(0, 200)))];
  console.log(`${red ? "RED  " : "GREEN"} ${name} ${file}: ${what}\n   ${lines.slice(0, 14).join("\n   ")}`);
}
