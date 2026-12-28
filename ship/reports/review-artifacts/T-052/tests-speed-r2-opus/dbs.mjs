// Lists the databases of a built server on 5433 and mine; with "drop" and a full name, drops that one (mine only).
import { createRequire } from "node:module";

const require = createRequire(new URL("./new/projects/yaarian/services/backend/src/", import.meta.url));
const { Client } = require("pg");
const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await client.connect();
const [, , word, name] = process.argv;
if (word === "drop") {
  if (!/^(yaarian_t052spo2_(guard_)?test|yaarian_built_[0-9a-f]{24})$/.test(name)) throw new Error("not mine");
  await client.query(`DROP DATABASE IF EXISTS "${name}"`);
}
const { rows } = await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_built%' OR datname LIKE 'yaarian_t052spo2%' ORDER BY 1");
console.log(new Date().toISOString(), rows.map((row) => row.datname));
await client.end();
