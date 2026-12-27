// create | drop my own test database on 127.0.0.1, by its full name.
import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const env = { ...process.env, DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_k3ro_test" };
delete env.DATABASE_URL;
const url = new URL(readConfig(env).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("local only");
url.pathname = "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 5000 });
try {
  if (process.argv[2] === "create") await pool.query("CREATE DATABASE yaarian_k3ro_test");
  if (process.argv[2] === "drop") await pool.query("DROP DATABASE yaarian_k3ro_test");
  console.log((await pool.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_k3r%'")).rows);
} finally { await pool.end(); }
