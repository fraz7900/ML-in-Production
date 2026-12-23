import { readFileSync } from "node:fs";

const dir = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data";
const load = (name) => {
  const report = JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8"));
  const tests = report.testResults.flatMap((file) => file.assertionResults.map((test) => ({
    key: `${file.name.replace(/^.*services\/backend\//, "")} :: ${test.fullName}`, status: test.status, ms: test.duration ?? 0 })));
  return { report, tests };
};
const runs = Object.fromEntries(["t047-run3b", "t047-run4", "t047-run5"].map((name) => [name, load(name)]));
for (const [name, { report, tests }] of Object.entries(runs)) {
  const counts = {};
  for (const { status } of tests) counts[status] = (counts[status] ?? 0) + 1;
  const end = Math.max(...report.testResults.map((file) => file.endTime));
  console.log(name, { files: report.testResults.length, tests: tests.length, counts, seconds: Math.round((end - report.startTime) / 1000) });
}
const asSet = (name) => new Set(runs[name].tests.map(({ key, status }) => `${key} => ${status}`));
const [a, b] = [asSet("t047-run3b"), asSet("t047-run5")];
console.log("only in run3b", [...a].filter((x) => !b.has(x)).length, "only in run5", [...b].filter((x) => !a.has(x)).length);
console.log("failed in run4", runs["t047-run4"].tests.filter(({ status }) => status === "failed"));
console.log("slowest in run5");
for (const { key, ms } of [...runs["t047-run5"].tests].sort((x, y) => y.ms - x.ms).filter(({ ms: t }) => t > 5000)) {
  console.log(Math.round(ms), key.slice(0, 190));
}
