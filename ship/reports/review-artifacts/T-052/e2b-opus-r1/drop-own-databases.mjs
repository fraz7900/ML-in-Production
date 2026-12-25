// Drops the three databases that this review made, by full name.
import { createRequire } from "node:module";

const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/src/db.ts", import.meta.url))("pg");
const admin = new Client({ host: "127.0.0.1", port: 5432, user: "yaarian", password: "yaarian_dev_only", database: "postgres" }); // pragma: allowlist secret
await admin.connect();
await admin.query("DROP DATABASE IF EXISTS e2bopus_r1_neighbour_test");
await admin.query("DROP DATABASE IF EXISTS e2bopus_r1_wire_old_test");
await admin.query("DROP DATABASE IF EXISTS e2bopus_r1_wire_new_test");
console.log((await admin.query("SELECT datname FROM pg_database ORDER BY 1")).rows.map((row) => row.datname).join(" "));
await admin.end();
