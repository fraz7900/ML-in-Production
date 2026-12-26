// A copy of the scanner with the smallest repair of F-T-051-530, and the same probe on it. Tracked files stay as they are.
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync(new URL("../../projects/yaarian/services/backend/src/lock-sites.ts", import.meta.url), "utf8");
const from = "sqlStatements(code, unescaped)\n";
if (src.split(from).length !== 2) throw new Error("target");
writeFileSync(new URL("./fixed-lock-sites.ts", import.meta.url), src.replace(from, "sqlStatements(code, (sql) => unescaped(stripSqlComments(sql)))\n"));
const probe = readFileSync(new URL("./locks.mjs", import.meta.url), "utf8");
writeFileSync(new URL("./locks-fixed.mjs", import.meta.url), probe.replace("../../projects/yaarian/services/backend/src/lock-sites.ts", "./fixed-lock-sites.ts"));
