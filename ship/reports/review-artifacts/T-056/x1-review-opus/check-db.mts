// Read only: does this review's database still exist, and who is connected to it?
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const url = new URL(readConfig().DATABASE_URL);
url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.href });
await client.connect();
console.log("databases", (await client.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_t056x1o_test'")).rows);
console.log("sessions", (await client.query(
  "SELECT pid, application_name, state, wait_event_type, wait_event, left(query, 80) AS query, now() - backend_start AS age FROM pg_stat_activity WHERE datname = 'yaarian_t056x1o_test' OR query LIKE '%yaarian_t056x1o_test%'")).rows);
await client.end();
