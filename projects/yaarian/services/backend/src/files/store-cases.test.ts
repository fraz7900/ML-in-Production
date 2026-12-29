// T-056 A3: further cases of the file store: its total and a line's share, the word about the room, the end in the
// second attempt, and a kind's own functions.
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { lockMembership, transact } from "../db.js";
import { skipDbTests } from "../test-db.js";
import type { Kind } from "./kinds.js";
import { createFileStore, mark, type Change } from "./store.js";
import { at, CLEAR, CONTENT, KEY, loose, outcome, people, save, storeOn, suite, trial,
  useStoreSuite } from "./test-store.js";

describe.skipIf(skipDbTests)("T-056 A3: the file store's further cases", () => {
  useStoreSuite();

  // A store with a total of so many bytes, and the words it says.
  function sized(total: number, kind: Kind = trial, pool: Pool = suite.pool) {
    const said: string[] = [];
    const warn = (code: string) => said.push(code);
    return { said, store: createFileStore({ pool, kinds: [kind], maxTotalMb: total / 2 ** 20, warn }) };
  }
  // A file of so many bytes that is already there, without a count.
  async function filled(owner: string, size: number) {
    const id = newOpaqueId("fil");
    await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, decode(repeat('00', $3::int), 'hex')))
      INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $2, 'trial', $1, '', $3::int)`,
    [id, owner, size]);
    return id;
  }

  it("says that the store is nearly full only for a save that is committed", async () => {
    const p = await people();
    await filled(p.friend, 8_000);
    // A lost connection: the database rolls back, and the connection is not used again.
    const lost = sized(10_000, trial, at([/^COMMIT/, async () => {
      throw Object.assign(new Error("Connection terminated"), { code: "08006" });
    }]));
    expect(await outcome(() => save(p, lost.store))).toBe("503 internal");
    expect(lost.said).toEqual([]);
    const whole = sized(10_000);
    expect(await outcome(() => save(p, whole.store))).toMatch(/^fil_/);
    expect(whole.said).toEqual(["files_nearly_full"]);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -1, undefined as unknown as number])(
    "makes no store with a total of %s", (maxTotalMb) => {
      expect(() => createFileStore({ pool: suite.pool, kinds: [trial], maxTotalMb, warn: () => {} })).toThrow();
    });

  it.each(["remove", "replace", "takeDown"] as const)(
    "counts a file with the mark of %s in the total and in the line's share", async (change) => {
      const p = await people();
      const marked = async (owner: string, size: number) => {
        const id = await filled(owner, size);
        const wanted = (change === "takeDown" ? { change } : { change, owner }) as Change;
        expect(await transact(suite.pool, (db) => mark(db, id, wanted))).toBe("set");
      };
      await marked(p.friend, 100_000);
      const full = sized(100_000);
      expect(await outcome(() => save(p, full.store))).toBe("503 files_full");
      expect(full.said).toEqual(["files_full"]);
      await marked(p.me, 2_000);
      const share = sized(100_000);
      expect(await outcome(() => save(p, share.store))).toBe("429 rate_limited");
      // A person's own limit is not a full store.
      expect(share.said).toEqual([]);
    });

  // `room` is what the place holds before the two saves, with the one that both ask for.
  it.each([["day", 10 ** 7, 0, false], ["share", 100_000, 2_000, true], ["store", 100_000, 90_000, false]] as const)(
    "gives two equal saves at once at the last place of the %s the one id", async (_, total, room, own) => {
      const p = await people(), { store } = sized(total, { ...trial, perDay: 1 });
      if (room) await filled(own ? p.me : p.friend, room - CONTENT.length);
      const [first, second] = await Promise.all([outcome(() => save(p, store)), outcome(() => save(p, store))]);
      expect(first).toMatch(/^fil_/);
      expect(second).toBe(first);
    });

  it("is over at 5 s also in the second attempt, with its connection in use: the keys are free", async () => {
    const p = await people();
    await save(p);
    const { rows: [row] } = await suite.pool.query("SELECT digest FROM files");
    await suite.pool.query(CLEAR);
    const losing = at([/INSERT INTO files/, async (run) => {
      await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))
        INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,
      [newOpaqueId("fil"), CONTENT, p.me, KEY, row.digest, CONTENT.length]);
      return run();
    }]);
    let ruled = 0;
    // The second time it waits past the end, without a statement.
    const stuck: Kind = { ...trial, rule: async (...args) => {
      await trial.rule(...args);
      if (++ruled === 2) await delay(7_500);
    } };
    const began = performance.now();
    expect(await outcome(() => save(p, storeOn(losing, stuck)))).toBe("503 internal");
    expect(performance.now() - began).toBeLessThan(5_600);
    expect(ruled).toBe(2);
    await transact(suite.pool, async (db) => {
      await db.query("SET LOCAL lock_timeout = 1000");
      await lockMembership(db, p.me, p.friend);
    });
    await delay(3_000);
    expect(suite.pool.idleCount).toBe(suite.pool.totalCount);
  }, 20_000);

  it("runs a kind's functions as its own, so that one that uses `this` goes on working", async () => {
    const own = { ...loose, name: "trial", asked: 0,
      async parties() { this.asked++; return []; },
      async rule() { this.asked++; },
      async use() { this.asked++; } };
    expect(await outcome(async () => save(await people(), storeOn(suite.pool, own)))).toMatch(/^fil_/);
    expect(own.asked).toBe(4);
  });
});
