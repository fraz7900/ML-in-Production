// node data/k3stack-o/write-results.mjs : writes data/t053-k3stack-o.json and data/t055-b2-stack-o.json.
// Titles of the old points are read from the old results; the numbers of the planted faults from the tables of run-faults.mjs.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { VERDICT_053, VERDICT_055, OLD_053, OLD_055, NEW_053, NEW_055 } from "./judged.mjs";
const HERE = new URL(".", import.meta.url).pathname;
const REVIEWS = "/home/fraz79/projects/paseo-trial-repo/data/reviews/";
const files = ["t053-k3e-opus-r2", "t053-k3e-astra-r2", "t053-k3g-opus-r2", "t053-k3g-astra-r2", "t053-k3c2-opus-r1", "t055-b2-opus-r1", "t055-b2-astra-r1"];
const before = new Map();
for (const file of files) for (const f of JSON.parse(readFileSync(`${REVIEWS}${file}.json`, "utf8")).findings) {
  const had = before.get(f.id);
  before.set(f.id, had && had.severity === "MAJOR" ? { ...had, was: [...had.was, `${file}: ${f.status}`] }
    : { ...f, was: [...had?.was ?? [], `${file}: ${f.status}`] });
}
const old = (task, list) => list.map(([n, status, file, line, evidence, test]) => {
  const f = before.get(`F-${task}-${n}`);
  if (!f) throw new Error(`no old point ${n}`);
  return { id: f.id, severity: f.severity, class: f.class, status, file, line, title: f.title, evidence, test, decision: null };
});
const fresh = (task, list) => list.map(([n, severity, cls, file, line, title, evidence, test]) =>
  ({ id: `F-${task}-${n}`, severity, class: cls, status: "open", file, line, title, evidence, test, decision: null }));
const write = (name, summary, findings) => {
  const ids = findings.map((f) => f.id);
  if (new Set(ids).size !== ids.length) throw new Error("an id stands twice");
  for (const f of findings) for (const key of ["file", "line", "title", "evidence", "test"]) if (!f[key]) throw new Error(`${f.id}: no ${key}`);
  writeFileSync(`${HERE}../${name}.json`, `${JSON.stringify({ summary, findings }, null, 1)}\n`);
  console.log(name, findings.length, findings.filter((f) => f.status !== "fixed").map((f) => `${f.id} ${f.severity} ${f.status}`));
};
const missing = (task, list) => [...before.keys()].filter((id) => id.startsWith(`F-${task}-`) && !list.some(([n]) => id === `F-${task}-${n}`));
console.log("old points without a line:", missing("T-053", OLD_053), missing("T-055", OLD_055));
write("t053-k3stack-o", VERDICT_053, [...fresh("T-053", NEW_053), ...old("T-053", OLD_053)]);
write("t055-b2-stack-o", VERDICT_055, [...fresh("T-055", NEW_055), ...old("T-055", OLD_055)]);
for (const table of ["near", "wide", "oldgreen", "oldwide"]) {
  const file = `${HERE}own/${table}.tsv`;
  if (existsSync(file)) {
    const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t"));
    console.log(table, rows.length, "red", rows.filter((r) => r[1] === "RED").length, "green", rows.filter((r) => r[1] === "GREEN").length,
      "other", rows.filter((r) => !["RED", "GREEN"].includes(r[1])).length, "not applied", rows.filter((r) => !/applied/.test(r[2])).length);
  }
}
