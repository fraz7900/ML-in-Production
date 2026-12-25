import { readFileSync } from "node:fs";
const report = JSON.parse(readFileSync(new URL("./faults.json", import.meta.url), "utf8"));
console.log(report.numTotalTests, report.numFailedTests);
for (const file of report.testResults) {
  const failed = file.assertionResults.filter((t) => t.status === "failed");
  console.log(file.projectName ?? file.name, failed.length ? "RED" : "green", failed.map((t) => `${t.title.slice(0, 40)} :: ${t.failureMessages[0]?.split("\n")[0].slice(0, 90)}`));
}
