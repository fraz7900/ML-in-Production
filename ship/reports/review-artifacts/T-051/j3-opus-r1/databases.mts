// Lists test databases and who is connected; drops one only when its full name is given and it is this review's own.
import pg from "../../../projects/yaarian/node_modules/pg/lib/index.js";
import { readConfig } from "../../../projects/yaarian/services/backend/src/config.ts";

const url = new URL(readConfig({ DEPLOY_ENV: "development" }).DATABASE_URL);
url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.href });
await client.connect();
if (process.argv[2] === "yaarian_j3opus_test") {
  await client.query("DROP DATABASE IF EXISTS yaarian_j3opus_test");
  console.log("dropped yaarian_j3opus_test");
}
console.log((await client.query("SELECT datname, (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datname = d.datname) AS sessions FROM pg_database d WHERE datname LIKE 'yaarian%' ORDER BY 1")).rows.map((one) => `${one.datname} ${one.sessions}`).join("\n"));
await client.end();
