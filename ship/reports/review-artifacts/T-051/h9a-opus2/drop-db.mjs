// Drops only this review's own test database on the fast server.
import { createRequire } from "node:module";

const require = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/package.json");
const { Client } = require("pg");
const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" }); // pragma: allowlist secret
await client.connect();
const left = async () => (await client.query("SELECT count(*)::int AS n FROM pg_database WHERE datname = 'yaarian_t051h9a_o2_test'")).rows[0].n;
console.log(`before: ${await left()}`);
await client.query("DROP DATABASE yaarian_t051h9a_o2_test");
console.log(`after: ${await left()}`);
await client.end();
