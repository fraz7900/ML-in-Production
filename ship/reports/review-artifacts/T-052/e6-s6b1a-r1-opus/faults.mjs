// Question 8: one planted fault at a time in this worktree, the tests, then the file as it was. Usage: node faults.mjs a b c
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const erase = `${backend}/src/safety/erase`;
const TESTS = process.env.SET === "model" ? ["--config", "../../../../data/t052-s6b1a-o/vitest.config.ts", "queue.check.ts"]
  : (process.env.SET === "old" ? ["f6b", "f6c", "f6c-d", "f6d", "f6d-guards", "f6e", "f7-clock"] : ["loop-all", "loop", "ended"])
    .map((name) => `src/safety/erase/${name}.test.ts`);

const FAULTS = {
  a: ["queue.ts", "a repeat visit moves the mark too", "queue.drain ? !more : !list.seen.has(item.id)", "queue.drain ? !more : true"],
  b: ["queue.ts", "an item with more goes to the front again, not behind the others", "list.items.push(item)", "list.items.unshift(item)"],
  c: ["queue.ts", "no owed first step for a late kind", "let must = first && turns.everyKind", "let must = false"],
  d: ["queue.ts", "a failed item keeps its place: the mark does not move", "catch { turns.failed(); }\n          const more", "catch { turns.failed(); list.items.shift(); list.seen.add(item.id); continue; }\n          const more"],
  e: ["queue.ts", "a stop is not seen between two items", "list.items.length && !turns.stopped() && (must", "list.items.length && (must"],
  f: ["queue.ts", "a stop is not seen between two kinds, nor after a pause", "        if (turns.stopped()) return;\n        let list", "        let list"],
  g: ["all-queues.ts", "a call step that must be tried again says nothing", "if (status === \"retry_later\") options.failed();", ""],
  h: ["all-queues.ts", "a batch of consent is taken as finished for this minute", "status === \"deleted_batch\" ? \"more\" : status === \"erased\" ? \"did\"", "status === \"deleted_batch\" || status === \"erased\" ? \"did\""],
  i: ["all-queues.ts", "the marks are not used: each list from the start", "[after?.ended ?? null, after?.id ?? null, options.limit]", "[null, null, options.limit]"],
  j: ["ended.ts", "an account that asked while barred is not in the narrowing", " UNION SELECT account_id FROM account_erasures\"", "\""],
  k: ["ended.ts", "the pairs of the second side are not in the narrowing", " UNION SELECT id FROM friendships WHERE account_b IN (${accounts})`", "`"],
  l: ["ended.ts", "removed pairs are not in the narrowing", "WHERE removed_at IS NOT NULL UNION", "WHERE false UNION"],
};

const env = { ...process.env, DATABASE_URL: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian", DEPLOY_ENV: "test",
  YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_t052s6bo_test" };
for (const name of process.argv.slice(2)) {
  const [file, what, from, to] = FAULTS[name];
  const path = `${erase}/${file}`, whole = readFileSync(path, "utf8");
  if (whole.split(from).length !== 2) throw new Error(`${name}: the text is there ${whole.split(from).length - 1} times`);
  let out = "", red = false;
  try {
    writeFileSync(path, whole.replace(from, () => to));
    out = execFileSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2", ...TESTS], { cwd: backend, env, encoding: "utf8", timeout: 150_000, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    red = true; out = `${error.stdout ?? ""}${error.stderr ?? ""}${error.code === "ETIMEDOUT" ? "\nTIMED OUT" : ""}`;
  } finally { writeFileSync(path, whole); }
  const failed = [...new Set(out.split("\n").filter((line) => /^\s+(×|FAIL)|^ FAIL|TIMED OUT|Tests  /.test(line)).map((line) => line.trim().slice(0, 190)))];
  console.log(`${red ? "RED  " : "GREEN"} ${name} ${file}: ${what}\n   ${failed.join("\n   ")}`);
}
