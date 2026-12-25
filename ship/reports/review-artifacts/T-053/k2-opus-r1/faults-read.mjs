import { readFileSync } from "node:fs";
const report = JSON.parse(readFileSync(new URL("faults.json", import.meta.url), "utf8"));
console.log(Object.keys(report.testResults[0]).join(), "|", Object.keys(report.testResults[0].assertionResults[0] ?? {}).join());
for (const file of report.testResults) {
  const red = file.assertionResults.filter((one) => one.status === "failed");
  console.log([file.projectName ?? file.project ?? "?", `${red.length}/${file.assertionResults.length}`, file.status, (file.message ?? "").slice(0, 140),
    red.map((one) => `${one.title.slice(0, 45)}: ${(one.failureMessages?.[0] ?? "").split("\n")[0].slice(0, 90)}`).join(" / ")].join(" | "));
}
