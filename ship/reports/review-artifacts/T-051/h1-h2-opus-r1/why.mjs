// Prints the real error behind startup_failed in the simulated image, on a database of its own.
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
const pg = createRequire(new URL("../../projects/yaarian/package.json", import.meta.url))("pg");
const url = (db) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${db}`; // pragma: allowlist secret
const name = `yaarian_probe_${randomBytes(12).toString("hex")}`;
const admin = new pg.Client({ connectionString: url("postgres") });
await admin.connect();
await admin.query(`CREATE DATABASE "${name}"`);
const { buildApp } = await import("./img/app/services/backend/dist/app.js");
const { readConfig } = await import("./img/app/services/backend/dist/config.js");
const app = buildApp({ config: readConfig({ DEPLOY_ENV: "development", DATABASE_URL: url(name), REDIS_URL: "redis://127.0.0.1:6379/9" }), maintenance: true });
await app.ready().then(() => console.log("ready"), (error) => console.log(error));
await app.close();
await admin.query(`DROP DATABASE "${name}"`);
await admin.end();
