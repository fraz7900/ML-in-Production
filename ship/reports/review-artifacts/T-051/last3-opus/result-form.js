// Review only: the form of a finding and of a result file.
const fs = require("node:fs");
const path = require("node:path");
const A = "projects/yaarian/apps/mobile/";
const row = (id, severity, cls, status, file, line, title, evidence, test) => {
  if (typeof line !== "number") throw new Error(`no line: ${id}`);
  return { id, severity, class: cls, status, file: file.startsWith("docs/") ? A + file : A + file, line, title, evidence, test, decision: null };
};
const write = (name, summary, findings) => {
  const ids = findings.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) throw new Error(`double id in ${name}`);
  fs.writeFileSync(path.join(__dirname, "..", name), `${JSON.stringify({ summary, findings }, null, 2)}\n`);
  const open = findings.filter((f) => f.status !== "fixed");
  console.log(name, findings.length, "points; open MAJOR:", open.filter((f) => f.severity === "MAJOR").map((f) => f.id).join(" ") || "none", "; open MINOR:", open.filter((f) => f.severity === "MINOR").map((f) => f.id).join(" ") || "none");
};
module.exports = { row, write, CTX: "[missing context] ", ORD: "[ordinary mistake] ", M: "data/last3-opus/", Q: "data/last3-opus/app-last-q/q/" };
