import { createRequire } from "node:module";

import { expect, it } from "vitest";

import { readConfig } from "@src/config.js";

// Drops this review's own database and nothing else.
it("drops yaarian_t052t3r1o_test", async () => {
  const { Pool } = createRequire(`${process.cwd()}/package.json`)("pg");
  const url = new URL(readConfig().DATABASE_URL);
  expect(url.hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  url.searchParams.delete("options");
  url.pathname = "/postgres";
  const admin = new Pool({ connectionString: url.href });
  try {
    await admin.query("DROP DATABASE IF EXISTS yaarian_t052t3r1o_test");
    expect((await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052t3r1o_test'")).rowCount).toBe(0);
  } finally { await admin.end(); }
});
