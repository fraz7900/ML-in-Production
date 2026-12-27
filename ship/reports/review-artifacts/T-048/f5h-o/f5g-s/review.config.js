const faults = require("./faults.js");
const file = "ui/ReportPanel.tsx";
const p = "projects/yaarian/apps/mobile/src/" + file;
if (process.env.FAULT === "start") faults.start = {
  file, from: require("fs").readFileSync(require("path").resolve(__dirname, "../..", p), "utf8"),
  to: require("fs").readFileSync(require("path").join(__dirname, "start.txt"), "utf8")
};
faults.afterLeave = {file, from: "thank && !seen && blockFailureSeen === undefined", to: "!seen && blockFailureSeen === undefined"};
faults.coverClaims = {file, from: "if (sameReport) {\n            if (covered())", to: "if (sameReport) {\n            if (covered() && request.report.text !== undefined)"};
module.exports = require("./jest.config.js");
