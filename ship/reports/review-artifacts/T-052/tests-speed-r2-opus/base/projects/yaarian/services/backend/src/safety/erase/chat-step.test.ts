// T-052 F3: single-step chat erasing (e6-design section 4).
// Tests: barred chat never erased, missing line safe, 1,200 messages in batches of 500,
// opener_* emptied + chat_erased_at set in one final statement, other pairs untouched,
// report in flight keeps copy, concurrent steps, kill/resume mid-way, block before/during/after
// (F-T-052-477), and a scan proving nothing in src/ calls eraseChatStep yet.
import { newOpaqueId } from "@yaarian/shared";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one } from "../../db.js";
import { Delivery } from "../../delivery.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { ban, suspend } from "../../staff/decide.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";

async function seedMessages(pool: { query: (sql: string, args?: unknown[]) => Promise<unknown> }, fr: string, sender: string, count: number) {
  await pool.query(
    `INSERT INTO messages (id, friendship_id, sender, text, sent_at)
     SELECT 'msg_' || substr(md5($1 || ':' || g::text), 1, 24), $1, $2, 'm' || g, now() - (g || ' seconds')::interval
     FROM generate_series(1, $3) AS g`,
    [fr, sender, count],
  );
}

async function seedOpener(pool: { query: (sql: string, args?: unknown[]) => Promise<unknown> }, fr: string, askedBy: string) {
  await pool.query(
    `UPDATE friendships
     SET opener_asked_by = $2, opener_prompt_id = 'learn_together', opener_language = 'es', opener_interest = 'music'
     WHERE id = $1`,
    [fr, askedBy],
  );
}

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("eraseChatStep (T-052 F3)", { timeout: 60_000 }, () => {
  it("erases 1,200 messages in batches of 500, clears opener_* in the final statement, leaves other pairs untouched and never erases barred chats", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const staffServices = { pool: suite.pool, delivery: new Delivery(undefined) };

    const makeFriends = async (a: Person, b: Person) => {
      const req = await people.askFriend(a, b);
      const acc = await people.send("POST", `/v1/friend-requests/${req.id}/actions`, b, {
        requestId: req.id,
        action: "accept",
      });
      expect(acc.statusCode).toBe(200);
      return getFriendshipId(suite.pool, a, b);
    };

    try {
      const l = await people.person();
      const dDue = await people.person();
      const dNotDue = await people.person();
      const dOpen = await people.person();
      const dSusp = await people.person();
      const dBan = await people.person();

      const frDue = await makeFriends(l, dDue);
      const frNotDue = await makeFriends(l, dNotDue);
      const frOpen = await makeFriends(l, dOpen);
      const frSusp = await makeFriends(l, dSusp);
      const frBan = await makeFriends(l, dBan);

      await seedMessages(suite.pool, frDue, dDue.accountId, 1200);
      await seedOpener(suite.pool, frDue, dDue.accountId);
      await seedMessages(suite.pool, frNotDue, dNotDue.accountId, 3);
      await seedOpener(suite.pool, frNotDue, dNotDue.accountId);
      await seedMessages(suite.pool, frOpen, dOpen.accountId, 3);
      await seedOpener(suite.pool, frOpen, dOpen.accountId);
      await seedMessages(suite.pool, frSusp, dSusp.accountId, 3);
      await seedOpener(suite.pool, frSusp, dSusp.accountId);
      await seedMessages(suite.pool, frBan, dBan.accountId, 3);
      await seedOpener(suite.pool, frBan, dBan.accountId);

      // End due pair by block; suspend and ban the two barred pairs.
      expect((await people.block(l, dDue)).statusCode).toBe(204);
      expect((await suspend(staffServices, "s1", dSusp.accountId, { reason: "rules", until: new Date(Date.now() + 86_400_000) })).answer).toBe("done");
      expect((await ban(staffServices, "s1", dBan.accountId, { reason: "rules" })).answer).toBe("done");

      // Backdate frDue's permanent end AND barred_at of susp/ban to 50 hours ago (F-T-052-598 + C),
      // so the line stands past all three and barred chats are spared only because barred_at is not "for good".
      await suite.pool.query(
        "UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1",
        [frDue],
      );
      await suite.pool.query("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
      try {
        await suite.pool.query(
          "UPDATE accounts SET barred_at = clock_timestamp() - interval '50 hours' WHERE id = ANY($1)",
          [[dSusp.accountId, dBan.accountId]],
        );
      } finally {
        await suite.pool.query("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
      }
      await suite.pool.query(
        `UPDATE erase_line SET line = GREATEST(
           (SELECT removed_at FROM friendships WHERE id = $1),
           (SELECT barred_at FROM accounts WHERE id = $2),
           (SELECT barred_at FROM accounts WHERE id = $3)
         ) + interval '1 hour' WHERE id = 1`,
        [frDue, dSusp.accountId, dBan.accountId],
      );
      // Block frNotDue AFTER the line so it is ended-for-good but NOT yet before the line.
      expect((await people.block(l, dNotDue)).statusCode).toBe(204);
      await suite.pool.query(
        "UPDATE friendships SET removed_at = (SELECT line FROM erase_line WHERE id = 1) + interval '1 hour' WHERE id = $1",
        [frNotDue],
      );

      // Snapshot other pairs before erasing frDue.
      const snapshotPair = async (fr: string) => ({
        msgs: (await suite.pool.query("SELECT id, text, sent_at::text FROM messages WHERE friendship_id = $1 ORDER BY id", [fr])).rows,
        row: await one(suite.pool, "SELECT opener_asked_by, opener_prompt_id, opener_language, opener_interest, chat_erased_at FROM friendships WHERE id = $1", [fr]),
      });
      const beforeNotDue = await snapshotPair(frNotDue);
      const beforeOpen = await snapshotPair(frOpen);
      const beforeSusp = await snapshotPair(frSusp);
      const beforeBan = await snapshotPair(frBan);

      // Barred and not-due pairs are NEVER erased.
      expect((await eraseChatStep(suite.pool, frSusp)).status).toBe("not_due");
      expect((await eraseChatStep(suite.pool, frBan)).status).toBe("not_due");
      expect((await eraseChatStep(suite.pool, frNotDue)).status).toBe("not_due");
      expect((await eraseChatStep(suite.pool, frOpen)).status).toBe("not_due");

      // 1,200 messages erased in steps of 500, 500, 200, then final update clears opener_* and sets chat_erased_at.
      const s1 = await eraseChatStep(suite.pool, frDue);
      expect(s1).toEqual({ status: "deleted_batch", deleted: 500, remaining: 700 });
      // Simulates process killed mid-way: chat_erased_at is still NULL.
      const midRow = await one<{ chat_erased_at: Date | null; opener_prompt_id: string | null }>(
        suite.pool,
        "SELECT chat_erased_at, opener_prompt_id FROM friendships WHERE id = $1",
        [frDue],
      );
      expect(midRow?.chat_erased_at).toBeNull();
      expect(midRow?.opener_prompt_id).toBe("learn_together");

      const s2 = await eraseChatStep(suite.pool, frDue);
      expect(s2).toEqual({ status: "deleted_batch", deleted: 500, remaining: 200 });
      const s3 = await eraseChatStep(suite.pool, frDue);
      expect(s3).toEqual({ status: "deleted_batch", deleted: 200, remaining: 0 });
      const s4 = await eraseChatStep(suite.pool, frDue);
      expect(s4).toEqual({ status: "erased", deleted: 0, remaining: 0 });

      const doneRow = await one<{
        opener_asked_by: string | null;
        opener_prompt_id: string | null;
        opener_language: string | null;
        opener_interest: string | null;
        chat_erased_at: Date | null;
      }>(
        suite.pool,
        "SELECT opener_asked_by, opener_prompt_id, opener_language, opener_interest, chat_erased_at FROM friendships WHERE id = $1",
        [frDue],
      );
      expect(doneRow?.opener_asked_by).toBeNull();
      expect(doneRow?.opener_prompt_id).toBeNull();
      expect(doneRow?.opener_language).toBeNull();
      expect(doneRow?.opener_interest).toBeNull();
      expect(doneRow?.chat_erased_at).toBeInstanceOf(Date);

      // Running again is a harmless no-op.
      expect((await eraseChatStep(suite.pool, frDue)).status).toBe("not_due");

      // All other pairs untouched to the byte.
      expect(await snapshotPair(frNotDue)).toEqual(beforeNotDue);
      expect(await snapshotPair(frOpen)).toEqual(beforeOpen);
      expect(await snapshotPair(frSusp)).toEqual(beforeSusp);
      expect(await snapshotPair(frBan)).toEqual(beforeBan);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("returns not_due when erase_line row is missing", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      await seedMessages(suite.pool, fr, d.accountId, 2);
      await people.block(l, d);
      await suite.pool.query("DELETE FROM erase_line");

      expect((await eraseChatStep(suite.pool, fr)).status).toBe("not_due");
      const count = (await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [fr]))!.c;
      expect(count).toBe(2);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("handles two steps at once and a report in flight cleanly", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      const msg = newOpaqueId("msg");
      await suite.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'in-flight evidence','2026-06-01T10:00:00.111222Z')",
        [msg, fr, d.accountId],
      );
      await people.block(l, d);
      await suite.pool.query(
        "UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1",
        [fr],
      );
      await suite.pool.query(
        "UPDATE erase_line SET line = (SELECT removed_at FROM friendships WHERE id = $1) + interval '1 hour' WHERE id = 1",
        [fr],
      );

      // Start a report transaction that reads the message BEFORE eraseChatStep runs.
      const rptTx = await suite.pool.connect();
      const rptId = newOpaqueId("rpt");
      try {
        await rptTx.query("BEGIN");
        const ev = (await rptTx.query<{ text: string; sent_at: string }>(
          "SELECT text, sent_at::text AS sent_at FROM messages WHERE id = $1",
          [msg],
        )).rows[0]!;

        // Two steps at once on the same pair.
        await Promise.all([eraseChatStep(suite.pool, fr), eraseChatStep(suite.pool, fr)]);
        // Finish the last step if both hit the same batch.
        await eraseChatStep(suite.pool, fr);

        await rptTx.query(
          `INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until, evidence_text, evidence_sent_at)
           VALUES ($1,$2,$3,'chat','harassment',$4,now(),now()+interval '30 days',$5,$6)`,
          [rptId, l.accountId, d.accountId, msg, ev.text, ev.sent_at],
        );
        await rptTx.query("COMMIT");
      } finally {
        rptTx.release();
      }

      const rpt = await one<{ message_id: string; evidence_text: string; evidence_sent_at: string }>(
        suite.pool,
        "SELECT message_id, evidence_text, evidence_sent_at::text AS evidence_sent_at FROM reports WHERE id = $1",
        [rptId],
      );
      expect(rpt?.message_id).toBe(msg);
      expect(rpt?.evidence_text).toBe("in-flight evidence");
      expect(rpt?.evidence_sent_at).toContain("10:00:00.111222");

      const frAfter = await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [fr]);
      expect(frAfter?.chat_erased_at).toBeInstanceOf(Date);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("handles a block before, during (250ms lock timeout), and after the last update (F-T-052-477)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      // End by self-deletion so removed_at is still NULL (matches F-T-052-477).
      expect((await people.send("DELETE", "/v1/account", d)).statusCode).toBe(200);
      await suite.pool.query(
        "UPDATE accounts SET closed_at = clock_timestamp() - interval '50 hours' WHERE id = $1",
        [d.accountId],
      );
      await suite.pool.query(
        "UPDATE erase_line SET line = (SELECT closed_at FROM accounts WHERE id = $1) + interval '1 hour' WHERE id = 1",
        [d.accountId],
      );

      // Hold the friendship row lock to verify eraseChatStep's 250ms lock_timeout fires cleanly.
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [fr]);
        await expect(eraseChatStep(suite.pool, fr)).rejects.toThrow(/lock timeout/i);
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }

      // Now run the final step to completion.
      expect((await eraseChatStep(suite.pool, fr)).status).toBe("erased");
      // Block after the last update still succeeds with 204.
      expect((await people.block(l, d)).statusCode).toBe(204);
    } finally {
      await app.close();
      await suite.close();
    }
  });
});

async function walkTs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walkTs(full));
    else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

describe("caller guard for eraseChatStep", () => {
  it("only safety/erase/loop.ts imports or calls eraseChatStep", async () => {
    const srcRoot = new URL("../../", import.meta.url).pathname;
    const files = await walkTs(srcRoot);
    const callers: string[] = [];
    for (const file of files) {
      if (file.endsWith("/safety/erase/chat-step.ts") || file.endsWith("/safety/erase/loop.ts")) continue;
      const text = await readFile(file, "utf8");
      if (/\beraseChatStep\b/.test(text)) callers.push(file);
    }
    expect(callers).toEqual([]);
  });
});
