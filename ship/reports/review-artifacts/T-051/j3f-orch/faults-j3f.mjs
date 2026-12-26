import fs from "node:fs";
import { execFileSync } from "node:child_process";

const ap = "projects/yaarian/services/backend/src/app.ts";
const sc = "projects/yaarian/services/backend/src/auth/small-clean.ts";
const fr = "projects/yaarian/services/backend/src/friends.ts";
const ls = "projects/yaarian/services/backend/src/lock-sites.ts";

const cases = [
  {
    name: "J3f-1: start left out (maintenance does not start smallClean)",
    file: ap,
    from: "startSmallClean(maintenancePool, logging.warnNotice)",
    to: "{ async close() {} }",
    suite: "src/auth/small-clean.test.ts",
    test: "buildApp starts small cleaning",
  },
  {
    name: "J3f-2: repeat left out (no setInterval in startSmallClean)",
    file: sc,
    from: "    interval = setInterval(trigger, SMALL_CLEAN_INTERVAL_MS);",
    to: "    // FAULT: no repeat interval",
    suite: "src/auth/small-clean.test.ts",
    test: "repeats after success",
  },
  {
    name: "J3f-3: close() does not wait for in-flight pass",
    file: sc,
    from: "      await inFlight;",
    to: "      // FAULT: do not await inFlight",
    suite: "src/auth/small-clean.test.ts",
    test: "repeats after success",
  },
  {
    name: "J3f-4 (622): second step runs after full-pool connect failure",
    file: sc,
    from: "  if (connectFailed) return;",
    to: "  // FAULT: continue after connect failure",
    suite: "src/auth/small-clean.test.ts",
    test: "622:",
  },
  {
    name: "J3f-5 (280/290): accept answer since from JS clock (+1 s)",
    file: fr,
    from: "        friendship = friendshipView({ ...inserted, friend: row.sender, friendHandle: accounts.get(row.sender)!.handle });",
    to: "        friendship = friendshipView({ ...inserted, since: new Date(inserted.since.getTime() + 1_000), friend: row.sender, friendHandle: accounts.get(row.sender)!.handle });",
    suite: "src/friend-request-answer.test.ts",
    test: "280/290:",
  },
  {
    name: "J3f-6: account_erasures lock rule removed",
    file: ls,
    from: "  for (const [file, source] of sources) {\n    const code = stripComments(source);\n    const mutates = sqlStatements(code).some(({ text }) => /\\b(?:UPDATE|DELETE\\s+FROM)\\s+account_erasures\\b/i.test(text));",
    to: "  for (const [file, source] of sources) {\n    const code = stripComments(source);\n    const mutates = false && Boolean(code);",
    suite: "src/lock-sites.test.ts",
    test: "account_erasures",
  },
];

for (const c of cases) {
  const orig = fs.readFileSync(c.file, "utf8");
  if (!orig.includes(c.from)) {
    console.log(`MISSING_TARGET | ${c.name}`);
    continue;
  }
  fs.writeFileSync(c.file, orig.replace(c.from, c.to), "utf8");
  let result = "GREEN (UNEXPECTED)";
  try {
    execFileSync(
      "npm",
      ["test", "-w", "@yaarian/backend", "--", c.suite, "-t", c.test, "--maxWorkers=1", "--no-file-parallelism"],
      { cwd: "projects/yaarian", stdio: "pipe", env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_j3f_test" } }
    );
  } catch (err) {
    result = err.status === 1 ? "RED" : `ERROR(${err.status})`;
  } finally {
    fs.writeFileSync(c.file, orig, "utf8");
  }
  console.log(`${result} | ${c.name}`);
}
