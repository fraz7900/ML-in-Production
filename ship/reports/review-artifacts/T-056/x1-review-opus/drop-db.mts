// Drops this review's own test database, by its full name, on 127.0.0.1 only.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("not the local server");
url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.href });
await client.connect();
const count = async () => (await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t056x1o_test'")).rowCount;
console.log("before", await count());
await client.query("DROP DATABASE yaarian_t056x1o_test");
console.log("after", await count());
await client.end();
