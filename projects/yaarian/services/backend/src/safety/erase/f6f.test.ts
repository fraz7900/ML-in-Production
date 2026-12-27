import { expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";

it.skipIf(skipDbTests)("F-T-052-731: warns when the query for due chats fails", async () => {
  const suite = await isolatedDatabase();
  try {
    await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");
    const pool = Object.create(suite.pool) as typeof suite.pool;
    const query = suite.pool.query.bind(suite.pool);
    let listFailures = 0;
    pool.query = (async (...args: Parameters<typeof query>) => {
      const [sql] = args;
      if (typeof sql === "string" && sql.startsWith("SELECT f.id,")) {
        listFailures++;
        throw new Error("due chat list unavailable");
      }
      return query(...args);
    }) as typeof query;

    const words: EraseLogWord[] = [];
    const loop = createEraseLoop({ pool, mode: "chats", warn: (word) => words.push(word) });
    await loop.tick();
    await loop.close();

    expect(listFailures).toBe(1);
    expect(words).toEqual(["erase_failed"]);
  } finally {
    await suite.close();
  }
});
