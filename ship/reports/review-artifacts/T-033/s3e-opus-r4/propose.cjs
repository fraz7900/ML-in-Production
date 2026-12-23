/** Tries the repair of finding 661 in the scratch copy fixed/: a report about another message or another call is another report. */
const fs = require("node:fs");
const path = require("node:path");

const target = path.join(__dirname, "fixed/src/viewmodel/safetyOutbox.ts");
const from = "item.screen === request.report.context);";
const to =
  "item.screen === request.report.context && item.request.report.messageId === request.report.messageId && item.request.report.callId === request.report.callId);";
const original = fs.readFileSync(target, "utf8");
if (original.split(from).length !== 2) throw new Error("not found once");
fs.writeFileSync(target, original.replace(from, () => to));
console.log("changed");
