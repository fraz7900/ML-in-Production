// Drops the review's own test database, and refuses every other name. No connection of others is ended.
import { createRequire } from "node:module";

const pg = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const name = process.argv[2];
if (name !== "yaarian_f1f6o_test") throw new Error("refused: not this review's database");
const { readConfig } = await import("../../projects/yaarian/services/backend/dist/config.js");
const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("refused: not local");
url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.href });
await client.connect();
await client.query('DROP DATABASE IF EXISTS "yaarian_f1f6o_test"');
const left = await client.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_f1f6o_test'");
console.log(`left: ${left.rowCount}`);
await client.end();
