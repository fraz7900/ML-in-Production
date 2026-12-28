import { eraseMap } from "../../projects/yaarian/services/backend/src/safety/erase/map.ts";

const tables = Object.values(eraseMap);
console.log({
  tables: tables.length,
  columns: tables.flatMap((t) => t.columns.flatMap((g) => g[0])).length,
  foreignKeys: tables.flatMap((t) => Object.keys(t.foreignKeys ?? {})).length,
  expressions: tables.flatMap((t) => Object.keys(t.expressions ?? {})).length,
});
