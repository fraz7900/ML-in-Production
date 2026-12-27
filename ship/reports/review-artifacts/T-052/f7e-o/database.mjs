// zone: the test's time expression over the hours in which New York changes its clock, one read-only statement.
// drop: drops my own test database by its full name. It ends nobody's connection: with one open, it fails.
import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const { Client } = createRequire(new URL("../../projects/yaarian/package.json", import.meta.url))("pg");
const target = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (target.hostname !== "127.0.0.1") throw new Error("not on loopback");
target.pathname = "/postgres";
const admin = new Client({ connectionString: target.href, connectionTimeoutMillis: 2_500 });
await admin.connect();
try {
  if (process.argv[2] === "zone") {
    console.log("server default zone:", (await admin.query("SHOW timezone")).rows[0].TimeZone);
    await admin.query("SET timezone = 'America/New_York'"); // this session only
    const { rows } = await admin.query(`
      SELECT count(*)::int AS moments, count(DISTINCT to_char(t, 'OF'))::int AS offsets,
        count(*) FILTER (WHERE (((t - 2 * interval '1 hour') - 24 * interval '1 hour') + 26::int * interval '1 hour')::text
          IS DISTINCT FROM (t + 0::int * interval '1 hour')::text)::int AS different
      FROM (SELECT generate_series(timestamptz '2026-10-30 00:00:00.123456Z', '2026-11-04Z', '10 minutes') AS t
        UNION ALL SELECT generate_series(timestamptz '2026-03-06 00:00:00.123456Z', '2026-03-11Z', '10 minutes')) s`);
    console.log("New York, both clock changes:", rows[0]);
  } else if (process.argv[2] === "drop") {
    await admin.query("DROP DATABASE IF EXISTS yaarian_f7eo_test");
    const left = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_f7eo_test'");
    console.log(left.rowCount === 0 ? "yaarian_f7eo_test is dropped" : "yaarian_f7eo_test is still there");
  } else throw new Error("zone or drop");
} finally {
  await admin.end();
}
