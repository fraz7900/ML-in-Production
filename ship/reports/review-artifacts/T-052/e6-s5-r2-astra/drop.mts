// node --import tsx ../../../../data/t052-s5-a2/drop.mts <database>   (from services/backend). Drops one of my two databases, by full name.
import { createRequire } from "node:module";

const backend = new URL("../../projects/yaarian/services/backend/", import.meta.url);
const { Client } = createRequire(new URL("package.json", backend))("pg");
const { readConfig } = await import(new URL("src/config.ts", backend).href);

const name = process.argv[2] ?? "";
if (name !== "yaarian_t052s5a2_test" && name !== "yaarian_t052s5a2_guard_test") throw new Error("not one of my databases");
const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") throw new Error("not a local server");
url.searchParams.delete("options");
url.pathname = "/postgres";
const client = new Client({ connectionString: url.href });
await client.connect();
try {
  const seen = async () => (await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_t052s5a2%' ORDER BY 1")).rows.map((r: { datname: string }) => r.datname);
  const users = (await client.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1", [name])).rows[0].n;
  console.log("before:", await seen(), "connections:", users);
  if (users > 0) throw new Error("somebody is connected");
  await client.query(`DROP DATABASE IF EXISTS "${name}"`);
  console.log("after:", await seen());
} finally {
  await client.end();
}
