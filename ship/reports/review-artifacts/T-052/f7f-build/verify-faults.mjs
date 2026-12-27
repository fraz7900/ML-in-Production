import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const dir = "data/f7f/";
const backend = "projects/yaarian/services/backend/src/";
const routes = backend + "safety/routes.ts";
const protectedFiles = [
  routes, ...["ended.ts", "loop.ts", "chat-step.ts", "f7-story.test.ts", "f7-clock.test.ts"]
    .map((name) => backend + "safety/erase/" + name),
  backend + "chat.ts",
];
const original = new Map(protectedFiles.map((path) => [path, readFileSync(path)]));
const verifyBytes = () => {
  for (const [path, before] of original) {
    assert(readFileSync(path).equals(before), `Unexpected changes in ${path}`);
  }
};
function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

for (const id of ["lost.raw", "truncated", "caller", "early", "never", "suspension"]) {
  const { status, output } = run("node", [dir + "replay.mjs", id]);
  console.log(output.trimEnd());
  assert.equal(status, 0);
  assert(output.includes(`${id} exit=1 `), `${id} did not fail its targeted tests`);
  assert(readFileSync(dir + id + ".log", "utf8").includes("AssertionError:"));
  verifyBytes();
}

{
  const { status, output } = run("node", [dir + "n2.mjs", "n2"]);
  console.log(output.trimEnd());
  assert.equal(status, 0);
  assert(output.includes("n2:RED"));
  assert(readFileSync(dir + "fault-n2.log", "utf8").includes("10 failed | 20 passed"));
  verifyBytes();
  console.log("n2: product and test files byte checked");
}

const marker = dir + "no-insert.loaded";
const anchor = "      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports";
const before = original.get(routes).toString("utf8");
assert.equal(before.split(anchor).length, 2);
const missed = `      if (evidence && !skippedReport) {
        skippedReport = true;
        noteMiss("returned 204 before reaching the held INSERT");
        return;
      }
`;
const instrumentation = `\nimport { appendFileSync as recordMiss } from "node:fs";
let skippedReport = false;
const noteMiss = (event: string) => recordMiss(${JSON.stringify(process.cwd() + "/" + marker)}, event + "\\n");
noteMiss("module loaded");
`;
let result;
try {
  writeFileSync(marker, "");
  writeFileSync(routes, before.replace(anchor, () => missed + anchor) + instrumentation);
  result = run("bash", [dir + "check.sh", "test", "src/safety/erase/f7-clock.test.ts", "-t", "case 5: report"]);
} finally {
  writeFileSync(routes, original.get(routes));
  verifyBytes();
}
writeFileSync(dir + "no-insert.log", result.output);
assert.equal(result.status, 1);
assert(readFileSync(marker, "utf8").includes("module loaded\nreturned 204 before reaching the held INSERT"));
assert(result.output.includes("expect(stored).toEqual("));
assert(result.output.includes("AssertionError: expected []"));
console.log("no-insert: report-first returned 204 before the held INSERT and failed the stored-evidence assertion. Source and tests byte checked.");
