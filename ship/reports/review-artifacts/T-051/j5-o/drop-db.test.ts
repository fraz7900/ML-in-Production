// J5 review, O: drops only yaarian_j5o_test, by its full name.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { expect, it } from "vitest";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";

it("drops yaarian_j5o_test", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  url.pathname = "/postgres";
  expect(url.hostname).toBe("127.0.0.1");
  const admin = new pg.Pool({ connectionString: url.href });
  try {
    await admin.query("DROP DATABASE IF EXISTS yaarian_j5o_test");
    expect((await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_j5o_test'")).rowCount).toBe(0);
  } finally {
    await admin.end();
  }
});
