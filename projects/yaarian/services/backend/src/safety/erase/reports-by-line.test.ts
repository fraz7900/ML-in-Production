// T-052 F2: POST /v1/reports refuses message and call reports where ended < line,
// in the same statement that reads the message or call (using endedAtSql and eraseLineSql).
import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { closeAccount } from "../../auth/close-account.js";
import { lockAccountForStatus, one } from "../../db.js";
import { change, Delivery } from "../../delivery.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { closeForPerson } from "../../staff/codes.js";
import { ban, lift, suspend } from "../../staff/decide.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";

async function setLineRelativeTo(pool: { query: (sql: string, args?: unknown[]) => Promise<unknown> }, refSql: string, args: unknown[], offset: string) {
  await pool.query(`UPDATE erase_line SET line = (${refSql}) + '${offset}'::interval WHERE id = 1`, args);
}

async function seedMessageAndCall(
  pool: { query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> },
  l: Person,
  d: Person,
) {
  const [lo, hi] = orderedPair(l.accountId, d.accountId);
  const fr = (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
  const msgId = newOpaqueId("msg");
  await pool.query(
    "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'evidence body', '2026-06-01T10:00:00.123456Z')",
    [msgId, fr, d.accountId],
  );
  const callId = newOpaqueId("call");
  await pool.query(
    `INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
     VALUES ($1, $2, $3, $4, 'ended', now() - interval '2 hours', now() - interval '1 hour')`,
    [callId, fr, d.accountId, l.accountId],
  );
  return { fr, msgId, callId };
}

describe.skipIf(skipDbTests)("POST /v1/reports by erase_line (T-052 F2)", { timeout: 60_000 }, () => {
  it("refuses message and call reports at 48.1h with the same 404 as unknown id, allows at 47.9h, for all 7 reasons, while person report and block stay open", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const delivery = new Delivery(undefined);
    const staffServices = { pool: suite.pool, delivery };
    const closeServices = {
      pool: suite.pool,
      config: suite.config,
      delivery,
      rate: new RateLimiter(undefined as never, suite.redisPrefix),
    } as never;

    const makeFriends = async (a: Person, b: Person) => {
      const req = await people.askFriend(a, b);
      const acc = await people.send("POST", `/v1/friend-requests/${req.id}/actions`, b, {
        requestId: req.id,
        action: "accept",
      });
      expect(acc.statusCode).toBe(200);
    };

    const reportMsg = (by: Person, target: Person, messageId: string) =>
      people.send("POST", "/v1/reports", by, {
        targetAccountId: target.accountId,
        context: "chat",
        category: "harassment",
        messageId,
      });

    const reportCall = (by: Person, target: Person, callId: string) =>
      people.send("POST", "/v1/reports", by, {
        targetAccountId: target.accountId,
        context: "call",
        category: "harassment",
        callId,
      });

    const reportPerson = (by: Person, target: Person) =>
      people.send("POST", "/v1/reports", by, {
        targetAccountId: target.accountId,
        context: "profile",
        category: "harassment",
      });

    try {
      const l = await people.person();
      const stranger = await people.person();
      const missingMsgRes = await reportMsg(l, stranger, newOpaqueId("msg"));
      expect(missingMsgRes.statusCode).toBe(404);
      const missingCallRes = await reportCall(l, stranger, newOpaqueId("call"));
      expect(missingCallRes.statusCode).toBe(404);

      const cases: Array<{
        name: string;
        end: (d: Person, fr: string) => Promise<void>;
        endTimeSql: (d: Person, fr: string) => { sql: string; args: unknown[] };
      }> = [
        {
          name: "block",
          end: async (d) => { expect((await people.block(l, d)).statusCode).toBe(204); },
          endTimeSql: (_d, fr) => ({ sql: "SELECT removed_at FROM friendships WHERE id = $1", args: [fr] }),
        },
        {
          name: "self_delete_active",
          end: async (d) => { expect((await people.send("DELETE", "/v1/account", d)).statusCode).toBe(200); },
          endTimeSql: (d) => ({ sql: "SELECT closed_at FROM accounts WHERE id = $1", args: [d.accountId] }),
        },
        {
          name: "staff_close",
          end: async (d) => { expect((await closeForPerson(closeServices, "s1", d.accountId)).answer).toBe("done"); },
          endTimeSql: (d) => ({ sql: "SELECT closed_at FROM accounts WHERE id = $1", args: [d.accountId] }),
        },
        {
          name: "replace",
          end: async (d) => {
            await change(suite.pool, async (tx, deliver) => {
              const key = await lockAccountForStatus(tx, d.accountId);
              await closeAccount({ db: tx, deliver, services: closeServices }, key!, {
                onlyIf: { activeWithProfileSet: false },
                between: "nothing",
                heldCall: "skip",
                mark: "none",
                erase: "nothing",
              });
            });
          },
          endTimeSql: (d) => ({ sql: "SELECT closed_at FROM accounts WHERE id = $1", args: [d.accountId] }),
        },
        {
          name: "suspend",
          end: async (d) => {
            expect((await suspend(staffServices, "s1", d.accountId, {
              reason: "rules",
              until: new Date(Date.now() + 7 * 86_400_000),
            })).answer).toBe("done");
          },
          endTimeSql: (d) => ({ sql: "SELECT barred_at FROM accounts WHERE id = $1", args: [d.accountId] }),
        },
        {
          name: "ban",
          end: async (d) => {
            expect((await ban(staffServices, "s1", d.accountId, { reason: "rules" })).answer).toBe("done");
          },
          endTimeSql: (d) => ({ sql: "SELECT barred_at FROM accounts WHERE id = $1", args: [d.accountId] }),
        },
        {
          name: "self_delete_barred",
          end: async (d) => {
            expect((await suspend(staffServices, "s1", d.accountId, {
              reason: "rules",
              until: new Date(Date.now() + 7 * 86_400_000),
            })).answer).toBe("done");
            expect((await people.send("DELETE", "/v1/account", d)).statusCode).toBe(200);
          },
          endTimeSql: (d) => ({ sql: "SELECT LEAST((SELECT barred_at FROM accounts WHERE id = $1), (SELECT asked_at FROM account_erasures WHERE account_id = $1))", args: [d.accountId] }),
        },
      ];

      for (const c of cases) {
        const d = await people.person();
        await makeFriends(l, d);
        const { fr, msgId, callId } = await seedMessageAndCall(suite.pool, l, d);
        await c.end(d, fr);
        const ref = c.endTimeSql(d, fr);

        // 47.9 hours after end: line = ended - 6 minutes (ended >= line).
        await setLineRelativeTo(suite.pool, ref.sql, ref.args, "-6 minutes");
        expect((await reportMsg(l, d, msgId)).statusCode, `${c.name} msg 47.9h`).toBe(204);
        expect((await reportCall(l, d, callId)).statusCode, `${c.name} call 47.9h`).toBe(204);

        // 48.1 hours after end: line = ended + 6 minutes (ended < line).
        await setLineRelativeTo(suite.pool, ref.sql, ref.args, "+6 minutes");
        const msg481 = await reportMsg(l, d, msgId);
        const call481 = await reportCall(l, d, callId);
        expect(msg481.statusCode, `${c.name} msg 48.1h`).toBe(404);
        expect(msg481.body, `${c.name} msg body matches missing`).toBe(missingMsgRes.body);
        expect(call481.statusCode, `${c.name} call 48.1h`).toBe(404);
        expect(call481.body, `${c.name} call body matches missing`).toBe(missingCallRes.body);

        // F-T-052-479: person report and block stay 204 even past 48h.
        expect((await reportPerson(l, d)).statusCode, `${c.name} person 48.1h`).toBe(204);
        expect((await people.block(l, d)).statusCode, `${c.name} block 48.1h`).toBe(204);
      }

      // Lift after 4 days opens reporting again.
      const dLift = await people.person();
      await makeFriends(l, dLift);
      const liftData = await seedMessageAndCall(suite.pool, l, dLift);
      expect((await suspend(staffServices, "s1", dLift.accountId, {
        reason: "rules",
        until: new Date(Date.now() + 7 * 86_400_000),
      })).answer).toBe("done");
      // Line 4 days past bar -> refused.
      await setLineRelativeTo(suite.pool, "SELECT barred_at FROM accounts WHERE id = $1", [dLift.accountId], "+48 hours");
      expect((await reportMsg(l, dLift, liftData.msgId)).statusCode).toBe(404);
      expect((await lift(staffServices, "s1", dLift.accountId)).answer).toBe("done");
      expect((await reportMsg(l, dLift, liftData.msgId)).statusCode).toBe(204);
      expect((await reportCall(l, dLift, liftData.callId)).statusCode).toBe(204);

      // F-T-052-476: L blocks D while D is suspended; after lift, reporting opens again ONLY until line passes block.
      const d476 = await people.person();
      await makeFriends(l, d476);
      const data476 = await seedMessageAndCall(suite.pool, l, d476);
      expect((await suspend(staffServices, "s1", d476.accountId, {
        reason: "rules",
        until: new Date(Date.now() + 7 * 86_400_000),
      })).answer).toBe("done");
      // Advance line to 1 hour past bar -> 404.
      await setLineRelativeTo(suite.pool, "SELECT barred_at FROM accounts WHERE id = $1", [d476.accountId], "+1 hour");
      expect((await reportMsg(l, d476, data476.msgId)).statusCode).toBe(404);
      // Now L blocks D at simulated hour 49 (after line = bar + 1h).
      expect((await people.block(l, d476)).statusCode).toBe(204);
      await suite.pool.query(
        "UPDATE friendships SET removed_at = (SELECT line FROM erase_line WHERE id = 1) + interval '48 hours' WHERE id = $1",
        [data476.fr],
      );
      // Lift D -> barred_at cleared, ended is now removed_at (> line) -> 204 again.
      expect((await lift(staffServices, "s1", d476.accountId)).answer).toBe("done");
      expect((await reportMsg(l, d476, data476.msgId)).statusCode).toBe(204);
      // Once line passes removed_at -> 404 again.
      await setLineRelativeTo(suite.pool, "SELECT removed_at FROM friendships WHERE id = $1", [data476.fr], "+1 minute");
      expect((await reportMsg(l, d476, data476.msgId)).statusCode).toBe(404);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("refuses ended chat reports when erase_line row is missing (unknown is not allowed)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const { msgId, callId } = await seedMessageAndCall(suite.pool, l, d);
      await people.block(l, d);
      await suite.pool.query("DELETE FROM erase_line");

      const rMsg = await people.send("POST", "/v1/reports", l, {
        targetAccountId: d.accountId,
        context: "chat",
        category: "harassment",
        messageId: msgId,
      });
      const rCall = await people.send("POST", "/v1/reports", l, {
        targetAccountId: d.accountId,
        context: "call",
        category: "harassment",
        callId,
      });
      expect(rMsg.statusCode).toBe(404);
      expect(rCall.statusCode).toBe(404);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("keeps a report's evidence copy and bare message_id when the message is erased before COMMIT", async () => {
    const suite = await isolatedDatabase();
    try {
      const a = newOpaqueId("acct");
      const b = newOpaqueId("acct");
      const fr = newOpaqueId("fr");
      const msg = newOpaqueId("msg");
      const rpt = newOpaqueId("rpt");
      const [lo, hi] = [a, b].sort();
      await suite.pool.query(
        "INSERT INTO accounts (id, handle, terms_version, declared_adult, status) VALUES ($1,'fa','2026-01-01',true,'active'), ($2,'fb','2026-01-01',true,'active')",
        [a, b],
      );
      await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,now())", [fr, lo, hi]);
      await suite.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'keep me','2026-06-01T12:00:00.654321Z')",
        [msg, fr, b],
      );

      const reportTx = await suite.pool.connect();
      try {
        await reportTx.query("BEGIN");
        const ev = (await reportTx.query<{ text: string; sent_at: string }>(
          "SELECT text, sent_at::text AS sent_at FROM messages WHERE id = $1",
          [msg],
        )).rows[0]!;
        // Concurrently erase the message before report INSERT/COMMIT.
        await suite.pool.query("DELETE FROM messages WHERE id = $1", [msg]);
        await reportTx.query(
          `INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until, evidence_text, evidence_sent_at)
           VALUES ($1,$2,$3,'chat','harassment',$4,now(),now()+interval '30 days',$5,$6)`,
          [rpt, a, b, msg, ev.text, ev.sent_at],
        );
        await reportTx.query("COMMIT");
      } finally {
        reportTx.release();
      }

      const row = await one<{ message_id: string; evidence_text: string; evidence_sent_at: string }>(
        suite.pool,
        "SELECT message_id, evidence_text, evidence_sent_at::text AS evidence_sent_at FROM reports WHERE id = $1",
        [rpt],
      );
      expect(row?.message_id).toBe(msg);
      expect(row?.evidence_text).toBe("keep me");
      expect(row?.evidence_sent_at).toContain("12:00:00.654321");
    } finally {
      await suite.close();
    }
  });
});
