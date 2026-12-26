// T-052 F4: small cleaning of expired account_erasures sign-in hashes (after 24 h)
// and expired invitations (1 day after expires_at, including linked codes).
// Does not depend on ERASING. Tests the server's own createLogging logger.
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { one } from "../db.js";
import { RateLimiter } from "../limits.js";
import { createLogging } from "../logging.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { claimInvitation, createInvitation, deleteExpiredInvitations } from "./invitations.js";
import {
  cleanExpiredErasureHashes,
  runSmallCleanOnce,
  SMALL_CLEAN_FIRST_DELAY_MS,
  startSmallClean,
} from "./small-clean.js";

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");

describe.skipIf(skipDbTests)("small cleaning (T-052 F4)", { timeout: 60_000 }, () => {
  it("keeps sign_in_hash until exactly 24 h (DELETE /v1/account retry still 200), then empties only hash and kept_until while keeping the row", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const d = await people.person();
      const first = await people.send("DELETE", "/v1/account", d);
      expect(first.statusCode).toBe(200);
      const beforeRow = await one<{
        account_id: string;
        asked_at: string;
        due_at: string;
        sign_in_hash: string | null;
        sign_in_kept_until: string | null;
      }>(
        suite.pool,
        "SELECT account_id, asked_at::text, due_at::text, sign_in_hash, sign_in_kept_until::text FROM account_erasures WHERE account_id = $1",
        [d.accountId],
      );
      expect(beforeRow?.sign_in_hash).toBeTruthy();

      // Just before 24 h (1 minute left): cleaning MUST leave hash intact; retry still returns 200 with same body.
      await suite.pool.query(
        "UPDATE account_erasures SET sign_in_kept_until = clock_timestamp() + interval '1 minute' WHERE account_id = $1",
        [d.accountId],
      );
      expect(await cleanExpiredErasureHashes(suite.pool)).toBe(0);
      const retryBefore = await people.send("DELETE", "/v1/account", d);
      expect(retryBefore.statusCode).toBe(200);
      expect(retryBefore.body).toBe(first.body);

      // Past 24 h: cleaning empties sign_in_hash and sign_in_kept_until, keeps account_id/asked_at/due_at, retry returns 401.
      await suite.pool.query(
        "UPDATE account_erasures SET sign_in_kept_until = clock_timestamp() WHERE account_id = $1",
        [d.accountId],
      );
      expect(await cleanExpiredErasureHashes(suite.pool)).toBe(1);
      const afterRow = await one<{
        account_id: string;
        asked_at: string;
        due_at: string;
        sign_in_hash: string | null;
        sign_in_kept_until: string | null;
      }>(
        suite.pool,
        "SELECT account_id, asked_at::text, due_at::text, sign_in_hash, sign_in_kept_until::text FROM account_erasures WHERE account_id = $1",
        [d.accountId],
      );
      expect(afterRow?.account_id).toBe(beforeRow?.account_id);
      expect(afterRow?.asked_at).toBe(beforeRow?.asked_at);
      expect(afterRow?.due_at).toBe(beforeRow?.due_at);
      expect(afterRow?.sign_in_hash).toBeNull();
      expect(afterRow?.sign_in_kept_until).toBeNull();

      const retryAfter = await people.send("DELETE", "/v1/account", d);
      expect(retryAfter.statusCode).toBe(401);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("deletes invitations only once a full day past expires_at (including linked codes) and never changes expired reply", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const closed = await people.person();
      const fresh = await createInvitation(suite.pool, 3600);
      const exp23h = await createInvitation(suite.pool, 3600);
      const exp24h = await createInvitation(suite.pool, 3600);
      const linkedExp = await createInvitation(suite.pool, 3600, closed.accountId);

      // Move expiries: fresh stays in future; exp23h is 23h59m past end (MUST stay); exp24h & linkedExp are 24h past end (MUST go).
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '23 hours 59 minutes' WHERE code_hash = $1",
        [hashOf(exp23h)],
      );
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '24 hours' WHERE code_hash = ANY($1)",
        [[hashOf(exp24h), hashOf(linkedExp)]],
      );

      // Expired code reply before cleaning.
      const beforeReply = await claimInvitation(suite.pool, exp24h);
      expect(beforeReply).toEqual({ ok: false });
      // Re-insert exp24h at exact 24h boundary to test cleaning deletion.
      await suite.pool.query(
        "INSERT INTO invitations (code_hash, created_at, expires_at) VALUES ($1, clock_timestamp() - interval '25 hours', clock_timestamp() - interval '24 hours')",
        [hashOf(exp24h)],
      );

      expect(await deleteExpiredInvitations(suite.pool)).toBe(2);

      // After cleaning: fresh and exp23h stay; exp24h and linkedExp are gone; expired reply is unchanged.
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(fresh)])).toBeTruthy();
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(exp23h)])).toBeTruthy();
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(exp24h)])).toBeUndefined();
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(linkedExp)])).toBeUndefined();
      expect(await claimInvitation(suite.pool, exp24h)).toEqual(beforeReply);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("handles concurrent claimInvitation and deleteExpiredInvitations cleanly, and rolled-back claim keeps the row", async () => {
    const suite = await isolatedDatabase();
    try {
      const codeOld = await createInvitation(suite.pool, 3600);
      const codeKeep = await createInvitation(suite.pool, 3600);
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '24 hours 1 minute' WHERE code_hash = $1",
        [hashOf(codeOld)],
      );
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '12 hours' WHERE code_hash = $1",
        [hashOf(codeKeep)],
      );

      // Rolled-back claim leaves row intact.
      const rbClient = await suite.pool.connect();
      try {
        await rbClient.query("BEGIN");
        const res = await claimInvitation(rbClient, codeKeep);
        expect(res).toEqual({ ok: false });
        await rbClient.query("ROLLBACK");
      } finally {
        rbClient.release();
      }
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(codeKeep)])).toBeTruthy();

      // Real lock race: claim holds row lock while deleteExpiredInvitations skips it without waiting or failing.
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        const claimRes = await claimInvitation(holder, codeOld);
        expect(claimRes).toEqual({ ok: false });
        const deletedWhileHeld = await deleteExpiredInvitations(suite.pool);
        expect(deletedWhileHeld).toBe(0);
        await holder.query("COMMIT");
      } finally {
        holder.release();
      }

      // Race simultaneously: neither throws, claim says no.
      const codeRace = await createInvitation(suite.pool, 3600);
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1",
        [hashOf(codeRace)],
      );
      const [claimRace] = await Promise.all([
        claimInvitation(suite.pool, codeRace),
        deleteExpiredInvitations(suite.pool),
      ]);
      expect(claimRace).toEqual({ ok: false });
    } finally {
      await suite.close();
    }
  });

  it("logs small_clean_failed through the server's own createLogging logger, isolates failures, handles two runners, and delays first run", async () => {
    const suite = await isolatedDatabase();
    const lines: string[] = [];
    const logging = createLogging((line) => lines.push(line));
    try {
      // Seed one expired code; force the hash step to fail by dropping/renaming nothing — use a proxy pool whose
      // first query targeting account_erasures throws, while invitations works!
      const codeExp = await createInvitation(suite.pool, 3600);
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1",
        [hashOf(codeExp)],
      );

      const flakyPool = {
        connect: async () => {
          const client = await suite.pool.connect();
          const origQuery = client.query.bind(client);
          let failedOnce = false;
          const wrapped = Object.create(client) as typeof client;
          wrapped.query = ((request: unknown, values?: unknown) => {
            const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
            if (!failedOnce && text.includes("account_erasures")) {
              failedOnce = true;
              return Promise.reject(new Error("boom secret_id_12345"));
            }
            return values !== undefined ? origQuery(request as string, values as unknown[]) : origQuery(request as string);
          }) as typeof client.query;
          wrapped.release = (err?: Error | boolean) => client.release(err);
          return wrapped;
        },
      } as unknown as typeof suite.pool;

      await runSmallCleanOnce(flakyPool, logging.warnNotice);

      // The real server logger MUST write {"error":"small_clean_failed"} and nothing else!
      expect(lines).toEqual(['{"error":"small_clean_failed"}\n']);
      // Failure in hash step MUST NOT stop the invitations step.
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(codeExp)])).toBeUndefined();

      // Two runners at once do no harm.
      const codeBoth = await createInvitation(suite.pool, 3600);
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1",
        [hashOf(codeBoth)],
      );
      await Promise.all([
        runSmallCleanOnce(suite.pool, logging.warnNotice),
        runSmallCleanOnce(suite.pool, logging.warnNotice),
      ]);
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(codeBoth)])).toBeUndefined();

      // First run is delayed (does not fire in the same second as startSmallClean).
      expect(SMALL_CLEAN_FIRST_DELAY_MS).toBeGreaterThanOrEqual(10_000);
      const codeDelayed = await createInvitation(suite.pool, 3600);
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1",
        [hashOf(codeDelayed)],
      );
      const handle = startSmallClean(suite.pool, logging.warnNotice);
      await handle.close();
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(codeDelayed)])).toBeTruthy();
    } finally {
      await suite.close();
    }
  });

  it("622: stops the pass when step 1 cannot get a connection, but still runs step 2 on a statement error", async () => {
    const suite = await isolatedDatabase();
    try {
      // Case A: pool.connect() rejects on step 1 -> must NOT call connect() a second time!
      let connectCalls = 0;
      const warnings: string[] = [];
      const fullPool = {
        connect: async () => {
          connectCalls += 1;
          throw new Error("timeout exceeded when trying to connect");
        },
      } as unknown as typeof suite.pool;
      await runSmallCleanOnce(fullPool, (code) => warnings.push(code));
      expect(connectCalls).toBe(1);
      expect(warnings).toEqual(["small_clean_failed"]);

      // Case B: step 1 gets a connection and its statement fails -> step 2 MUST still run.
      const codeExp = await createInvitation(suite.pool, 3600);
      await suite.pool.query(
        "UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1",
        [hashOf(codeExp)],
      );
      let stmtCalls = 0;
      const warnings2: string[] = [];
      const stmtFailPool = {
        connect: async () => {
          stmtCalls += 1;
          const client = await suite.pool.connect();
          const origQuery = client.query.bind(client);
          const wrapped = Object.create(client) as typeof client;
          wrapped.query = ((request: unknown, values?: unknown) => {
            const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
            if (text.includes("account_erasures")) return Promise.reject(new Error("statement failed"));
            return values !== undefined ? origQuery(request as string, values as unknown[]) : origQuery(request as string);
          }) as typeof client.query;
          wrapped.release = (err?: Error | boolean) => client.release(err);
          return wrapped;
        },
      } as unknown as typeof suite.pool;
      await runSmallCleanOnce(stmtFailPool, (code) => warnings2.push(code));
      expect(stmtCalls).toBe(2);
      expect(warnings2).toEqual(["small_clean_failed"]);
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(codeExp)])).toBeUndefined();
    } finally {
      await suite.close();
    }
  });

  it("611/620: repeats after success and after failure, and close() waits for a pass under way", async () => {
    vi.useFakeTimers();
    try {
      const suite = await isolatedDatabase();
      try {
        let passes = 0;
        let releasePass!: () => void;
        let passStarted!: () => void;
        let holdPass = false;
        const started = new Promise<void>((resolve) => { passStarted = resolve; });
        const pool = {
          connect: async () => {
            passes += 1;
            if (holdPass) {
              passStarted();
              await new Promise<void>((resolve) => { releasePass = resolve; });
            }
            // Fail first pass (connect error), succeed on subsequent passes.
            if (passes === 1) throw new Error("first pass fails");
            return suite.pool.connect();
          },
        } as unknown as typeof suite.pool;
        const warnings: string[] = [];
        const handle = startSmallClean(pool, (code) => warnings.push(code));
        // First delay (60 s): runs pass 1 (fails, logs once).
        await vi.advanceTimersByTimeAsync(SMALL_CLEAN_FIRST_DELAY_MS);
        expect(passes).toBe(1);
        expect(warnings).toEqual(["small_clean_failed"]);
        // Next interval (5 min): repeats after failure and runs pass 2.
        holdPass = true;
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        await started;
        expect(passes).toBe(2);
        // close() waits for pass 2 to finish before resolving.
        let closed = false;
        const closing = handle.close().then(() => { closed = true; });
        await Promise.resolve();
        expect(closed).toBe(false);
        releasePass();
        await closing;
        expect(closed).toBe(true);
      } finally {
        await suite.close();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("611/620: buildApp starts small cleaning only when maintenance is true", async () => {
    const suite = await isolatedDatabase();
    vi.useFakeTimers();
    const origConnect = suite.pool.connect.bind(suite.pool);
    try {
      let calls = 0;
      const appOff = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: false });
      await appOff.ready();
      suite.pool.connect = (async () => { calls += 1; return origConnect(); }) as typeof suite.pool.connect;
      await vi.advanceTimersByTimeAsync(SMALL_CLEAN_FIRST_DELAY_MS + 1_000);
      expect(calls).toBe(0);
      await appOff.close();

      // With maintenance: true on a fresh app, advancing past the first delay triggers small cleaning.
      const spy = vi.spyOn(await import("./small-clean.js"), "startSmallClean");
      const appOn = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true });
      await appOn.ready();
      expect(spy).toHaveBeenCalledTimes(1);
      await appOn.close();
      spy.mockRestore();
    } finally {
      suite.pool.connect = origConnect;
      vi.useRealTimers();
      await suite.close();
    }
  });
});
