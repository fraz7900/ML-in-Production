import { createRequire } from "node:module";

const require = createRequire(new URL("./after/projects/yaarian/package.json", import.meta.url));
const { Client } = require("pg");
const url = new URL(process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian");
if (url.hostname !== "127.0.0.1" || (url.port || "5432") !== "5432") {
  throw new Error("Expected local PostgreSQL on 127.0.0.1:5432");
}
url.pathname = "/postgres";
url.search = "";
const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await client.connect();
  await client.query("DROP DATABASE IF EXISTS yaarian_f6f_test");
  const result = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", ["yaarian_f6f_test"]);
  if (result.rowCount !== 0) throw new Error("yaarian_f6f_test still exists");
  console.log("Verified yaarian_f6f_test is absent");
} finally {
  await client.end();
}
