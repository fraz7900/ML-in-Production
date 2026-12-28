// Drops the two databases of this review by full name, one after the other. Ends nobody's connection.
import { createRequire } from "node:module";

const BACKEND = new URL("../../projects/yaarian/services/backend/", import.meta.url);
const { Pool } = createRequire(new URL("src/app.ts", BACKEND))("pg");
const { readConfig } = await import(new URL("src/config.ts", BACKEND).href);
const url = new URL(readConfig().DATABASE_URL);
url.searchParams.delete("options");
url.pathname = "/postgres";
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("not the local server");
const admin = new Pool({ connectionString: url.href, max: 1 });
const left = async () => (await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_t052s2ar2o%' ORDER BY 1")).rows.map((row: { datname: string }) => row.datname);
console.log("before", await left());
await admin.query("DROP DATABASE yaarian_t052s2ar2o_test");
await admin.query("DROP DATABASE yaarian_t052s2ar2o_guard_test");
console.log("after", await left());
await admin.end();
