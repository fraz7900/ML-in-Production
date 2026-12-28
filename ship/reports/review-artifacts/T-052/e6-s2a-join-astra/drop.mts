import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const name = process.argv[2];
if (!["yaarian_t052ja_test", "yaarian_t052ja_guard_test"].includes(name)) throw Error("unexpected database");
const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw Error("expected loopback");
url.pathname = "/postgres";
const db = new Client({ connectionString: url.href });
await db.connect();
try {
  console.log((await db.query("DROP DATABASE " + name)).command, name);
} finally { await db.end(); }
