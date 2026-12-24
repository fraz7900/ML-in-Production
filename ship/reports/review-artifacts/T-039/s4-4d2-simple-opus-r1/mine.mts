/** Lists the schemas of open test sessions with the process that holds them (read only), to find the one my own probe left. */
import { createRequire } from "node:module";

const { Client } = createRequire(`${process.cwd()}/package.json`)("pg");
const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test", connectionTimeoutMillis: 2_500, query_timeout: 5_000 }); // pragma: allowlist secret
await client.connect();
console.log((await client.query("SELECT pid, application_name, client_port, state, backend_start, left(query, 90) AS query FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() ORDER BY backend_start")).rows);
const { rows } = await client.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite_%'");
console.log("suite schemas", rows.length);
for (const { nspname } of rows) {
  try {
    const { rows: calls } = await client.query(`SELECT count(*)::int AS n FROM "${nspname}".calls WHERE id = 'call_1' AND caller = 'acc_a'`);
    if (calls[0].n) console.log("holds the rows of my probe:", nspname);
  } catch { /* another shape */ }
}
await client.end();
