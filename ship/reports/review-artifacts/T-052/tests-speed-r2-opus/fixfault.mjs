// Correction of my faults rowOnce, rowAlways and mintOnce: wait only while the row is there AND somebody holds it.
import { readFileSync, writeFileSync } from "node:fs";

for (const copy of ["base", "old", "new", "fixtry"]) {
  const path = new URL(`./${copy}/projects/yaarian/services/backend/src/consent/v3.ts`, import.meta.url);
  const text = readFileSync(path, "utf8");
  const from = `    if (await one(db, sql, args)) return waited;`;
  if (text.split(from).length !== 2) throw new Error(copy);
  writeFileSync(path, text.replace(from, () => `    if (await one(db, sql, args) || !await one(db, sql.replace(" FOR SHARE SKIP LOCKED", ""), args)) return waited;`));
}
console.log("corrected");
