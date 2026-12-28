// Who made the databases of a built server: when, how many tables, who is connected. Read only.
import { createRequire } from "node:module";

const require = createRequire(new URL("./new/projects/yaarian/services/backend/src/", import.meta.url));
const { Client } = require("pg");
const url = (name) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/${name}`;
const client = new Client({ connectionString: url("postgres") });
await client.connect();
const { rows } = await client.query(`SELECT datname, (pg_stat_file('base/' || oid || '/PG_VERSION')).modification AS made,
  (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datname = d.datname) AS connections FROM pg_database d WHERE datname LIKE 'yaarian_built%'`);
for (const row of rows) {
  const own = new Client({ connectionString: url(row.datname) });
  await own.connect();
  const tables = (await own.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'")).rows[0].n;
  await own.end();
  console.log(row.datname, row.made.toISOString(), "connections", row.connections, "tables", tables);
}
await client.end();
