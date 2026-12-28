// Read only: prints what the database says beside what the map says, and compares the old map with the new one.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { eraseMap } from "../../projects/yaarian/services/backend/src/safety/erase/map.ts";

const ts = createRequire(new URL("../../projects/yaarian/package.json", import.meta.url))("typescript");
const source = execFileSync("git", ["show", "078b74bf28f63b364670fa6b16882e7dbe0a8eab:projects/yaarian/services/backend/src/safety/erase/map.ts"], { encoding: "utf8" });
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const old = (await import(`data:text/javascript,${encodeURIComponent(js)}`)).eraseMap;

const flat = (map: any) => new Map<string, any[]>(Object.entries<any>(map).flatMap(([table, entry]) =>
  entry.columns.flatMap(([names, disposition, reason, statistics, step]: any[]) =>
    names.map((name: string) => [`${table}.${name}`, [disposition, step ?? "-", Array.isArray(statistics) ? statistics[0] : statistics ?? "-", reason, Array.isArray(statistics) ? statistics[1] : ""]]))));
const before = flat(old);
const after = flat(eraseMap);
console.log("columns before / after", before.size, after.size);
for (const [name, now] of after) {
  const was = before.get(name);
  if (!was) console.log("NEW", name);
  else if (was[0] !== now[0] || was[1] !== now[1]) console.log("DISPOSITION OR STEP CHANGED", name, was, now);
  else if (was[2] !== now[2]) console.log("statistics word:", name, was[2], "->", now[2], now[4]);
}
for (const [table, entry] of Object.entries<any>(eraseMap)) {
  const was = old[table];
  if (was.disposition !== entry.disposition || was.emptiedBy !== entry.emptiedBy || was.reason !== entry.reason) console.log("TABLE CHANGED", table);
  if (was.countBeforeFinish !== (entry.disposition === "goes")) console.log("COUNT DIFFERS FROM goes", table);
  if (Object.keys(was.foreignKeys ?? {}).join() !== Object.keys(entry.foreignKeys ?? {}).join()) console.log("FK LIST CHANGED", table);
}

const suite = await isolatedDatabase();
try {
  const { rows } = await suite.pool.query(`
    SELECT c.relname || '.' || a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attstattarget AS target,
      (SELECT string_agg(pg_get_constraintdef(k.oid), ' ;; ') FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c' AND a.attnum = ANY(k.conkey)) AS checks
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1`);
  console.log("\ncolumn | type | target | category | reason | checks");
  for (const row of rows) {
    const said = after.get(row.name)!;
    if (said[4] || said[2] === "off") console.log([row.name, row.type, row.target, said[2] === "off" ? "off" : said[4], said[3], (row.checks ?? "").slice(0, 160)].join(" | "));
  }
  console.log("off in the database:", rows.filter((row: any) => row.target === 0).map((row: any) => row.name).join(", "));
  const keys = await suite.pool.query(`SELECT conrelid::regclass || '.' || conname AS name, confdeltype, confupdtype FROM pg_constraint
    WHERE contype = 'f' AND connamespace = current_schema()::regnamespace AND (confdeltype <> 'a' OR confupdtype <> 'a')`);
  console.log("foreign keys with an action:", JSON.stringify(keys.rows));
  const version = await suite.pool.query("SHOW server_version");
  console.log("server", version.rows[0].server_version);
} finally {
  await suite.close();
}
