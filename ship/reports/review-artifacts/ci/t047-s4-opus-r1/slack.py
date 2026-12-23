"""d-slack: read the statement_timeout the budget helper has set, instead of measuring the overrun."""
from pathlib import Path

BASE = Path(__file__).resolve().parent
TEST = """import { afterAll, beforeAll, expect, it } from "vitest";

import { transactWithin } from "./budget.js";
import { isolatedDatabase } from "./test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
afterAll(async () => { await suite?.close(); }, 15_000);

it("slack probe: the statement timeout is never above the budget", async () => {
  const ms = await transactWithin(suite.pool, 2_000, async (db) =>
    (await db.query("SELECT setting::int AS ms FROM pg_settings WHERE name = 'statement_timeout'")).rows[0].ms);
  console.log(`WAITED statement_timeout ${ms}`);
  expect(ms).toBeLessThanOrEqual(2_000);
});
"""
for copy in ("head", "f3"):
    (BASE / copy / "services/backend/src/d-slack.test.ts").write_text(TEST)
print("ok")
