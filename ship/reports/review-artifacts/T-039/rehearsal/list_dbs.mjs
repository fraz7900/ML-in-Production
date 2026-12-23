// Read only: the databases of the shared Postgres whose name begins with yaarian_e2e_.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(fileURLToPath(new URL("../../projects/yaarian/package.json", import.meta.url)));
const { Client } = require("pg");

const client = new Client({
  connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres", // pragma: allowlist secret
  connectionTimeoutMillis: 2_500,
});
await client.connect();
try {
  const { rows } = await client.query(
    "SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_e2e\\_%' ORDER BY datname",
  );
  console.log(`${rows.length} database(s) named yaarian_e2e_*`);
  for (const row of rows) console.log(row.datname);
} finally {
  await client.end();
}
