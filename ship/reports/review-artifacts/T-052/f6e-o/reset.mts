// Drops named probe schemas inside my own database only: tsx reset.mts sfail ssame
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
url.pathname = "/yaarian_f6eo_test";
const p = new pg.Pool({ connectionString: url.href, max: 1 });
if ((await p.query("SELECT current_database() AS d")).rows[0].d !== "yaarian_f6eo_test") throw Error();
for (const s of process.argv.slice(2)) { if (!/^s[a-z0-9]+$/.test(s)) throw Error(s); await p.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`); }
await p.end();
