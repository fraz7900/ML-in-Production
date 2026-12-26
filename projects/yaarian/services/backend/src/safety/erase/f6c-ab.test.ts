// T-052 F6c A & B: red tests for single-release on late expiry (A) and per-statement server statement_timeout (B).
import { describe, expect, it, vi } from "vitest";

import { transact } from "../../db.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";

describe.skipIf(skipDbTests)("F6c A & B: transact deadline fixes", { timeout: 30_000 }, () => {
  it("A: releases client exactly once with the expiry error when an answer arrives after the deadline", async () => {
    const suite = await isolatedDatabase();
    let mono = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
    try {
      const origConnect = suite.pool.connect.bind(suite.pool);
      const releasedWith: unknown[] = [];
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const origQuery = client.query.bind(client);
              const origRelease = client.release.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (request: unknown, values?: unknown) => {
                      const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
                      if (text.includes("SELECT 1")) mono += 1500;
                      return values !== undefined
                        ? origQuery(request as string, values as unknown[])
                        : origQuery(request as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      releasedWith.push(err);
                      return origRelease(err);
                    };
                  }
                  const v = Reflect.get(c, cp, c);
                  return typeof v === "function" ? v.bind(c) : v;
                },
              });
            };
          }
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });

      await expect(
        transact(wrappedPool, async (db) => {
          await db.query("SELECT 1");
        }, { transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow("Query read timeout");
      // MUST release exactly ONCE (not twice!) with an error.
      expect(releasedWith).toHaveLength(1);
      expect(releasedWith[0]).toBeInstanceOf(Error);
    } finally {
      perfSpy.mockRestore();
      await suite.close();
    }
  });

  it("B: lowers server statement_timeout to remaining time on each statement so a long query ends at ~1 s", async () => {
    const suite = await isolatedDatabase();
    try {
      const start = performance.now();
      await expect(
        transact(suite.pool, async (db) => {
          await db.query("SELECT pg_sleep(0.55)");
          // Remaining time is ~450 ms: pg_sleep(2) MUST be cancelled by PostgreSQL around 1 s total, NOT 1.55 s!
          await db.query("SELECT pg_sleep(2)");
        }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow(/statement timeout/i);
      const elapsed = performance.now() - start;
      expect(elapsed).toBeLessThan(1_350);
    } finally {
      await suite.close();
    }
  });

  it("578 COMMIT bound: passes remaining deadline as query_timeout to COMMIT", async () => {
    const suite = await isolatedDatabase();
    let mono = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
    const commitTimeouts: Array<number | undefined> = [];
    try {
      const origConnect = suite.pool.connect.bind(suite.pool);
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const origQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (request: unknown, values?: unknown) => {
                      const cfg = typeof request === "string" ? { text: request } : (request as { text?: string; query_timeout?: number });
                      if (cfg.text?.includes("SELECT 1")) mono += 600;
                      if (cfg.text === "COMMIT") commitTimeouts.push(cfg.query_timeout);
                      return values !== undefined
                        ? origQuery(request as string, values as unknown[])
                        : origQuery(request as string);
                    };
                  }
                  const v = Reflect.get(c, cp, c);
                  return typeof v === "function" ? v.bind(c) : v;
                },
              });
            };
          }
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });
      await transact(wrappedPool, async (db) => { await db.query("SELECT 1"); }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 });
      expect(commitTimeouts).toEqual([400]);
    } finally {
      perfSpy.mockRestore();
      await suite.close();
    }
  });
});
