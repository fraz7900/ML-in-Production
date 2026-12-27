// Drops only the database yaarian_srv5bp_test, by its full name.
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";

const { Pool } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");

async function main(): Promise<void> {
  const url = new URL(readConfig().DATABASE_URL);
  url.searchParams.delete("options");
  url.pathname = "/postgres";
  const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  try {
    await admin.query("DROP DATABASE yaarian_srv5bp_test");
    const left = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_srv5bp_test'");
    console.log(`yaarian_srv5bp_test left: ${left.rowCount}`);
  } finally {
    await admin.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
