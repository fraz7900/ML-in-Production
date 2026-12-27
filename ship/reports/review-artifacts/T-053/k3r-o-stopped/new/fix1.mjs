// Edits my own probe only: reports are put in by SQL (this kit has no report()).
import { readFileSync, writeFileSync } from "node:fs";
const file = new URL("./menu.probe.test.ts", import.meta.url).pathname;
let t = readFileSync(file, "utf8");
const start = t.indexOf("  await k.sql(`INSERT INTO reports"), end = t.indexOf("  let down = false;");
t = t.slice(0, start) + "  await report(a.accountId, b.accountId);\n" + t.slice(end);
t = t.replace("await k.report(a, b);", "await report(a.accountId, b.accountId);");
t = t.replace(`import { afterAll,`, `import { newOpaqueId } from "@yaarian/shared";\nimport { afterAll,`);
t = t.replace("async function menus(", `const report = (by: string, about: string) => k.sql(\`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
  VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')\`, [newOpaqueId("rpt"), by, about]);

async function menus(`);
writeFileSync(file, t);
