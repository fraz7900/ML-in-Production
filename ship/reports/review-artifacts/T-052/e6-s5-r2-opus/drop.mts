// Drops ONE database of this review, named in full on the command line. Without a name it only lists them. Ends nobody's connection.
import { createRequire } from "node:module";

const MINE = ["yaarian_t052s5o2_test", "yaarian_t052s5o2_guard_test"];
const name = process.argv[2];
if (name !== undefined && !MINE.includes(name)) throw new Error("not a database of this review");
const BACKEND = new URL("../../projects/yaarian/services/backend/", import.meta.url);
const { Pool } = createRequire(new URL("src/app.ts", BACKEND))("pg");
const { readConfig } = await import(new URL("src/config.ts", BACKEND).href);
const url = new URL(readConfig().DATABASE_URL);
url.searchParams.delete("options");
url.pathname = "/postgres";
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("not the local server");
const admin = new Pool({ connectionString: url.href, max: 1 });
try {
  const left = async () => (await admin.query("SELECT datname FROM pg_database WHERE datname = ANY($1) ORDER BY 1", [MINE])).rows
    .map((row: { datname: string }) => row.datname);
  console.log("before", await left());
  if (name !== undefined) {
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    console.log("after", await left());
  }
} finally {
  await admin.end();
}
