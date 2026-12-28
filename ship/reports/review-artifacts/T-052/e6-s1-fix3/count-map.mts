// T-052 S1: the sizes of the erasure map, for the PR text.
import { eraseMap } from "../../projects/yaarian/services/backend/src/safety/erase/map.ts";

const tables = Object.values(eraseMap);
console.log({
  tables: tables.length,
  columns: tables.flatMap((table) => table.columns.flatMap((group) => group[0])).length,
  foreignKeys: tables.flatMap((table) => Object.keys(table.foreignKeys ?? {})).length,
  indexExpressions: tables.flatMap((table) => Object.keys(table.expressions ?? {})).length,
});
