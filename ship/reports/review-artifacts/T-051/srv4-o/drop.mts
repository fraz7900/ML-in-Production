// Drops O's own database by its full name; without FORCE, so it ends nobody's connection.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";

const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") throw new Error("not the local server");
url.pathname = "/postgres";
const admin = new pg.Client({ connectionString: url.href });
await admin.connect();
try {
  await admin.query("DROP DATABASE IF EXISTS yaarian_srv4o_test");
  const { rows } = await admin.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_srv4o_test'");
  console.log("left:", rows.length);
} finally {
  await admin.end();
}
