import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAppPool } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-048 S6: the app's connections start with PostgreSQL's JIT compiler off (D-400).
describe.skipIf(skipDbTests)("the app's database connections", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;

  beforeAll(async () => { db = await isolatedDatabase(); });
  afterAll(async () => { await db.close(); });

  async function show(url: URL, setting: "jit" | "search_path"): Promise<unknown> {
    const pool = createAppPool(url.href, 1);
    try {
      return (await pool.query(`SHOW ${setting}`)).rows[0][setting];
    } finally {
      await pool.end();
    }
  }

  it("turns the JIT compiler off when the URL has no options of its own", async () => {
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    expect(await show(url, "jit")).toBe("off");
  });

  // pg takes the URL's options instead of the pool's, never the two together.
  it("leaves the options of a URL in force", async () => {
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.set("options", `-c search_path=${db.redisPrefix}`);
    expect(await show(url, "search_path")).toBe(db.redisPrefix);
  });

  // The way out for a connection pooler that refuses the start option.
  it("sends no option of its own for a URL with an empty one", async () => {
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    const bare = new Pool({ connectionString: url.href, max: 1 });
    try {
      const unset = (await bare.query("SHOW jit")).rows[0].jit;
      url.searchParams.set("options", "");
      expect(await show(url, "jit")).toBe(unset);
      expect(unset).toBe("on");
    } finally {
      await bare.end();
    }
  });
});
