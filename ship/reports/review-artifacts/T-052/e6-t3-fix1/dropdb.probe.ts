// Drops this task's own database and nothing else.
import { createRequire } from "node:module";

import { expect, it } from "vitest";

import { readConfig } from "@src/config.js";

it("drops yaarian_t052t3f1_test", async () => {
  const { Pool } = createRequire(`${process.cwd()}/package.json`)("pg");
  const url = new URL(readConfig().DATABASE_URL);
  expect(url.hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  url.searchParams.delete("options");
  url.pathname = "/postgres";
  const admin = new Pool({ connectionString: url.href });
  try {
    await admin.query("DROP DATABASE IF EXISTS yaarian_t052t3f1_test");
    expect((await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052t3f1_test'")).rowCount).toBe(0);
  } finally { await admin.end(); }
}, 540_000);
