// Drops exactly the orchestrator's three own test databases (question 56 (a), D-562). Local development server only.
// Usage: node drop.mjs <path of the pg package's lib/index.js>
import { pathToFileURL } from "node:url";

const { default: pg } = await import(pathToFileURL(process.argv[2]).href);
const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await client.connect();
try {
  for (const name of ["yaarian_orch_a_test", "yaarian_orch_b_test", "yaarian_orch_c_test"]) {
    await client.query(`DROP DATABASE "${name}"`);
    console.log("dropped", name);
  }
  console.log("left:", (await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_orch%'")).rows);
} finally {
  await client.end();
}
