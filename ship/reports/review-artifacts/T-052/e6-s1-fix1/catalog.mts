import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

const suite = await isolatedDatabase();
try {
  const result = await suite.pool.query(`
    SELECT c.relname, k.position, pg_get_indexdef(i.indexrelid, k.position::int, false) AS expression
    FROM pg_index i JOIN pg_class c ON i.indexrelid = c.oid
    CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
    WHERE c.relnamespace = current_schema()::regnamespace AND k.attnum = 0 ORDER BY 1, 2
  `);
  console.log(JSON.stringify(result.rows, null, 2));
  const types = await suite.pool.query(`
    SELECT format_type(a.atttypid, NULL) AS type, array_agg(c.relname || '.' || a.attname) AS columns
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
    GROUP BY 1 ORDER BY 1
  `);
  for (const row of types.rows) console.log(row.type, row.columns.length, row.type === "uuid" ? row.columns : "");
} finally {
  await suite.close();
}
