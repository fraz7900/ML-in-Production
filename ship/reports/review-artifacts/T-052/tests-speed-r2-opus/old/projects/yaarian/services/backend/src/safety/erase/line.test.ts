// T-052 F1: the erase line (e6-design section 3).
import { describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { advanceLine, goOnLine, readLine } from "./line.js";

describe.skipIf(skipDbTests)("erase_line", () => {
  it("throws when the singleton row is missing", async () => {
    const db = await isolatedDatabase();
    try {
      await db.pool.query("DELETE FROM erase_line");
      await expect(readLine(db.pool)).rejects.toThrow();
      await expect(advanceLine(db.pool)).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("persists across reads and advances normally within 24h", async () => {
    const db = await isolatedDatabase();
    try {
      // Seed line to now - 49h (normal 1h tick).
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '49 hours' WHERE id = 1");
      const before = await readLine(db.pool);
      const res = await advanceLine(db.pool);
      expect(res.status).toBe("ok");
      expect(res.reason).toBeUndefined();
      expect(res.line.getTime()).toBeGreaterThan(before.getTime());

      // Second immediate read (simulating restart) sees the persisted line.
      const after = await readLine(db.pool);
      expect(after.getTime()).toBe(res.line.getTime());
    } finally {
      await db.close();
    }
  });

  it("waits on first start when migration is older than 24h, and goOnLine clears it", async () => {
    const db = await isolatedDatabase();
    try {
      // Simulate migration 73 hours ago -> line is now - 73h (25h behind target now - 48h).
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      const before = await readLine(db.pool);
      const res = await advanceLine(db.pool);
      expect(res.status).toBe("erase_waits_for_clock");
      expect(res.reason).toBe("clock_ahead");
      expect(res.line.getTime()).toBe(before.getTime());

      const went = await goOnLine(db.pool);
      expect(went.status).toBe("ok");
      expect(went.line.getTime()).toBeGreaterThan(before.getTime() + 24 * 3600_000 - 5000);
    } finally {
      await db.close();
    }
  });

  it("clock set back by 25h and 27h keeps the line and returns erase_waits_for_clock; 23h stays ok", async () => {
    const db = await isolatedDatabase();
    try {
      // Back 23h: line is now - 25h (<= now - 24h). Line does not move back, status ok.
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '25 hours' WHERE id = 1");
      const b23 = await readLine(db.pool);
      const r23 = await advanceLine(db.pool);
      expect(r23.status).toBe("ok");
      expect(r23.line.getTime()).toBe(b23.getTime());

      // Back 25h: line is now - 23h (> now - 24h).
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '23 hours' WHERE id = 1");
      const b25 = await readLine(db.pool);
      const r25 = await advanceLine(db.pool);
      expect(r25.status).toBe("erase_waits_for_clock");
      expect(r25.reason).toBe("clock_behind");
      expect(r25.line.getTime()).toBe(b25.getTime());
      // goOnLine must NOT move the line back either.
      const g25 = await goOnLine(db.pool);
      expect(g25.status).toBe("erase_waits_for_clock");
      expect(g25.reason).toBe("clock_behind");
      expect(g25.line.getTime()).toBe(b25.getTime());

      // Back 27h: line is now - 21h (> now - 24h).
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '21 hours' WHERE id = 1");
      const b27 = await readLine(db.pool);
      const r27 = await advanceLine(db.pool);
      expect(r27.status).toBe("erase_waits_for_clock");
      expect(r27.reason).toBe("clock_behind");
      expect(r27.line.getTime()).toBe(b27.getTime());
    } finally {
      await db.close();
    }
  });

  it("clock ahead by 23h moves the line; ahead by 25h waits", async () => {
    const db = await isolatedDatabase();
    try {
      // Ahead 23h: target - line = 23h (line = now - 71h). Moves!
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '71 hours' WHERE id = 1");
      const b23 = await readLine(db.pool);
      const r23 = await advanceLine(db.pool);
      expect(r23.status).toBe("ok");
      expect(r23.line.getTime()).toBeGreaterThan(b23.getTime() + 22 * 3600_000);

      // Ahead 25h: target - line = 25h (line = now - 73h). Waits!
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      const b25 = await readLine(db.pool);
      const r25 = await advanceLine(db.pool);
      expect(r25.status).toBe("erase_waits_for_clock");
      expect(r25.reason).toBe("clock_ahead");
      expect(r25.line.getTime()).toBe(b25.getTime());
    } finally {
      await db.close();
    }
  });

  it("enforces exact microsecond boundary on both sides of the 24h guard", async () => {
    const db = await isolatedDatabase();
    try {
      // Clock behind boundary: line = now - 24h + 1s (past guard -> waits) vs now - 24h - 1s (ok).
      const fixedNow = new Date("2026-06-01T12:00:00.000000Z");
      const atMinus24h = new Date(fixedNow.getTime() - 24 * 3600_000);
      await db.pool.query("UPDATE erase_line SET line = $1::timestamptz + interval '1 microsecond' WHERE id = 1", [atMinus24h.toISOString()]);
      const rOverBehind = await advanceLine(db.pool, { now: fixedNow.toISOString() });
      expect(rOverBehind.status).toBe("erase_waits_for_clock");
      expect(rOverBehind.reason).toBe("clock_behind");

      await db.pool.query("UPDATE erase_line SET line = $1::timestamptz WHERE id = 1", [atMinus24h.toISOString()]);
      const rExactBehind = await advanceLine(db.pool, { now: fixedNow.toISOString() });
      expect(rExactBehind.status).toBe("ok");

      // Clock ahead boundary: target = now - 48h = 2026-05-30T12:00:00Z.
      // line = target - 24h - 1us => diff > 24h => waits.
      // line = target - 24h       => diff = 24h => ok and moves to target.
      const atMinus72h = new Date(fixedNow.getTime() - 72 * 3600_000);
      await db.pool.query("UPDATE erase_line SET line = $1::timestamptz - interval '1 microsecond' WHERE id = 1", [atMinus72h.toISOString()]);
      const rOverAhead = await advanceLine(db.pool, { now: fixedNow.toISOString() });
      expect(rOverAhead.status).toBe("erase_waits_for_clock");
      expect(rOverAhead.reason).toBe("clock_ahead");

      await db.pool.query("UPDATE erase_line SET line = $1::timestamptz WHERE id = 1", [atMinus72h.toISOString()]);
      const rExactAhead = await advanceLine(db.pool, { now: fixedNow.toISOString() });
      expect(rExactAhead.status).toBe("ok");
      expect(rExactAhead.line.toISOString()).toBe(new Date(fixedNow.getTime() - 48 * 3600_000).toISOString());
    } finally {
      await db.close();
    }
  });

  it("serializes two concurrent ticks without moving the line backward", async () => {
    const db = await isolatedDatabase();
    try {
      await db.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '50 hours' WHERE id = 1");
      const [a, b] = await Promise.all([advanceLine(db.pool), advanceLine(db.pool)]);
      expect(a.status).toBe("ok");
      expect(b.status).toBe("ok");
      const finalLine = await readLine(db.pool);
      expect(finalLine.getTime()).toBe(Math.max(a.line.getTime(), b.line.getTime()));
    } finally {
      await db.close();
    }
  });
});
