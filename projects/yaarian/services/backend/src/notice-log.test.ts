// F-T-029-1591 (PR #155 round 2, Opus): a pair dropped at the pending cap and a failed notice job each leave ONE fixed-code warning in
// the log (rate limited per interval), with no account id, handle or pair id in it. Before, the counters nobody read were the only trace
// and the failure went through a free-text logger call that the sanitizing writer turned into a bare "internal".
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { NOTICE_PENDING_CAP, NOTICE_SWEEP_INTERVAL_MS } from "./consent/notice.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("notice job warnings (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  const lines: string[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, log: (line) => lines.push(line) });
  }, 15_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 15_000);

  it("logs one notice_dropped warning, with no identifiers, when pairs overflow the pending cap", async () => {
    const ids = Array.from({ length: NOTICE_PENDING_CAP + 25 }, () => newOpaqueId("fshp"));
    app.notice.pause(); // nothing runs, so the pending set fills and the overflow is dropped
    for (const id of ids) app.notice.enqueue(id);
    expect(app.notice.counters().dropped).toBe(25);
    expect(lines.filter((line) => line === '{"error":"notice_dropped"}\n')).toHaveLength(1);
    expect(lines.join("")).not.toMatch(/fshp|acct/);
  });

  it("logs one notice_job_failed warning, with no identifiers, when jobs fail", async () => {
    lines.length = 0;
    app.notice.resume();
    await app.notice.drain();
    const failuresBefore = app.notice.counters().failures;
    await suite.pool.query("ALTER TABLE friendships RENAME TO friendships_gone"); // the job's first read now fails
    try {
      const ids = [newOpaqueId("fshp"), newOpaqueId("fshp"), newOpaqueId("fshp")];
      for (const id of ids) app.notice.enqueue(id);
      await app.notice.drain();
      expect(app.notice.counters().failures - failuresBefore).toBe(3);
    } finally {
      await suite.pool.query("ALTER TABLE friendships_gone RENAME TO friendships");
    }
    expect(lines.filter((line) => line === '{"error":"notice_job_failed"}\n')).toHaveLength(1);
    expect(lines.join("")).not.toMatch(/fshp|acct/);
  });
});

// F-T-029-1622: the sweep's catch logs the fixed code notice_sweep_failed (once per interval, no identifiers). Only the interval is
// faked, so the rate limit still sees real time.
describe.skipIf(skipDbTests)("notice sweep failure warning (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  it("logs one notice_sweep_failed warning, with no identifiers, when the sweep throws", async () => {
    const suite = await isolatedDatabase();
    const lines: string[] = [];
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = buildApp({ ...suite, maintenance: true, log: (line) => lines.push(line) });
    try {
      await app.ready();
      const sweep = vi.spyOn(app.notice, "sweep").mockRejectedValue(new Error("acct_leak fshp_leak"));
      await vi.advanceTimersByTimeAsync(NOTICE_SWEEP_INTERVAL_MS * 2);
      expect(sweep).toHaveBeenCalledTimes(2);
      expect(lines.filter((line) => line === '{"error":"notice_sweep_failed"}\n')).toHaveLength(1);
      expect(lines.join("")).not.toMatch(/fshp|acct/);
    } finally {
      vi.useRealTimers();
      await app.close();
      await suite.close();
    }
  });
});
