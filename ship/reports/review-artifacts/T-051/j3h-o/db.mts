// Lists the schemas left in this reviewer's database; with "drop" it drops that one database by its full name.
import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("not local");
url.searchParams.delete("options");
const ask = async (database: string, sql: string) => {
  url.pathname = `/${database}`;
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try { return (await client.query(sql)).rows; } finally { await client.end(); }
};
const there = () => ask("postgres", "SELECT count(*)::int AS n FROM pg_database WHERE datname = 'yaarian_j3ho_test'");
if ((await there())[0].n === 1) {
  console.log("schemas left", JSON.stringify(await ask("yaarian_j3ho_test", "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'")));
  console.log("sessions", JSON.stringify(await ask("postgres", "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = 'yaarian_j3ho_test'")));
}
if (process.argv[2] === "drop") {
  await ask("postgres", "DROP DATABASE IF EXISTS yaarian_j3ho_test");
  console.log("databases of that name", (await there())[0].n);
}
