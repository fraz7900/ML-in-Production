// T-052 F1: the one SQL definition of `ended` and `endedForGood` (e6-design section 2),
// tested across all seven reasons on real routes and staff functions, plus bar transitions
// and a single-definition scan.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { closeAccount } from "../../auth/close-account.js";
import { lockAccountForStatus, one, type Db } from "../../db.js";
import { change, Delivery } from "../../delivery.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { closeForPerson } from "../../staff/codes.js";
import { ban, lift, suspend } from "../../staff/decide.js";
import { callPeople } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { endedAtSql, endedForGoodAtSql } from "./ended.js";

async function readEnded(db: Db, viewer: string, other: string) {
  const [lo, hi] = orderedPair(viewer, other);
  return one<{
    ended: Date | null;
    for_good: Date | null;
    barred_at: Date | null;
    closed_at: Date | null;
    asked_at: Date | null;
    removed_at: Date | null;
  }>(
    db,
    `SELECT
       ${endedAtSql("f", "$3")} AS ended,
       ${endedForGoodAtSql("f")} AS for_good,
       (SELECT barred_at FROM accounts WHERE id = $3) AS barred_at,
       (SELECT closed_at FROM accounts WHERE id = $3) AS closed_at,
       (SELECT asked_at FROM account_erasures WHERE account_id = $3) AS asked_at,
       f.removed_at
     FROM friendships f
     WHERE f.account_a = $1 AND f.account_b = $2`,
    [lo, hi, other],
  );
}

describe.skipIf(skipDbTests)("ended and endedForGood (real routes & staff functions)", { timeout: 60_000 }, () => {
  it("handles all 7 end reasons and bar transitions", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app);
    const delivery = new Delivery(undefined);
    const staffServices = { pool: suite.pool, delivery };
    const closeServices = { pool: suite.pool, config: suite.config, delivery, rate: new RateLimiter(undefined as never, suite.redisPrefix) } as never;
    const makeFriends = async (a: { id: string; token: string }, b: { id: string; token: string }) => {
      const req = await app.inject({
        method: "POST",
        url: "/v1/friend-requests",
        headers: { authorization: `Bearer ${a.token}` },
        payload: { recipientId: b.id, introPromptId: "say_hi" },
      });
      expect(req.statusCode).toBe(201);
      const { id } = req.json() as { id: string };
      const acc = await app.inject({
        method: "POST",
        url: `/v1/friend-requests/${id}/actions`,
        headers: { authorization: `Bearer ${b.token}` },
        payload: { action: "accept" },
      });
      expect(acc.statusCode).toBe(200);
    };

    try {
      const l = await people.register("living_f1");

      // 1. Block (POST /v1/blocks) -> removed_at sets both ended and endedForGood.
      const dBlock = await people.register("block_f1");
      await makeFriends(l, dBlock);
      const beforeBlock = await readEnded(suite.pool, l.id, dBlock.id);
      expect(beforeBlock?.ended).toBeNull();
      expect(beforeBlock?.for_good).toBeNull();

      const blockRes = await app.inject({
        method: "POST",
        url: "/v1/blocks",
        headers: { authorization: `Bearer ${l.token}` },
        payload: { accountId: dBlock.id },
      });
      expect(blockRes.statusCode).toBe(204);
      const afterBlock = await readEnded(suite.pool, l.id, dBlock.id);
      expect(afterBlock?.ended).toBeInstanceOf(Date);
      expect(afterBlock?.for_good?.getTime()).toBe(afterBlock?.removed_at?.getTime());

      // 2. Self-delete while active (DELETE /v1/account) -> closed_at & asked_at set both.
      const dDel = await people.register("del_f1");
      await makeFriends(l, dDel);
      const delRes = await app.inject({
        method: "DELETE",
        url: "/v1/account",
        headers: { authorization: `Bearer ${dDel.token}` },
      });
      expect(delRes.statusCode).toBe(200);
      const afterDel = await readEnded(suite.pool, l.id, dDel.id);
      expect(afterDel?.ended).toBeInstanceOf(Date);
      expect(afterDel?.for_good).toBeInstanceOf(Date);
      expect(afterDel?.barred_at).toBeNull();

      // 3. Staff close -> closed_at sets both.
      const dClose = await people.register("close_f1");
      await makeFriends(l, dClose);
      const staffClose = await closeForPerson(closeServices, "s1", dClose.id);
      expect(staffClose.answer).toBe("done");
      const afterClose = await readEnded(suite.pool, l.id, dClose.id);
      expect(afterClose?.ended).toBeInstanceOf(Date);
      expect(afterClose?.for_good).toBeInstanceOf(Date);

      // 4. Same-phone replacement (closeAccount as replace.ts does) -> closed_at sets both.
      const dRep = await people.register("rep_f1");
      await makeFriends(l, dRep);
      await change(suite.pool, async (tx, deliver) => {
        const key = await lockAccountForStatus(tx, dRep.id);
        expect(key).toBeTruthy();
        await closeAccount({ db: tx, deliver, services: closeServices }, key!, {
          onlyIf: { activeWithProfileSet: false },
          between: "nothing",
          heldCall: "skip",
          mark: "none",
          erase: "nothing",
        });
      });
      const afterRep = await readEnded(suite.pool, l.id, dRep.id);
      expect(afterRep?.ended).toBeInstanceOf(Date);
      expect(afterRep?.for_good).toBeInstanceOf(Date);

      // 5. Suspend -> ended is barred_at, endedForGood is NULL.
      //    Renewed suspension keeps barred_at. Ban keeps barred_at.
      //    Lift to active clears barred_at -> ended becomes NULL again.
      //    Second suspension gets a NEW (later) barred_at.
      const dSusp = await people.register("susp_f1");
      await makeFriends(l, dSusp);
      const s1 = await suspend(staffServices, "s1", dSusp.id, {
        reason: "rules",
        until: new Date(Date.now() + 3600_000),
      });
      expect(s1.answer).toBe("done");
      const r1 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r1?.ended).toBeInstanceOf(Date);
      expect(r1?.for_good).toBeNull();
      // L's own suspension must NOT count for L.
      const selfView = await readEnded(suite.pool, dSusp.id, l.id);
      expect(selfView?.ended).toBeNull();
      expect(selfView?.for_good).toBeNull();

      // Renew suspension -> barred_at unchanged.
      const s2 = await suspend(staffServices, "s1", dSusp.id, {
        reason: "harassment",
        until: new Date(Date.now() + 7200_000),
      });
      expect(s2.answer).toBe("done");
      const r2 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r2?.barred_at?.getTime()).toBe(r1?.barred_at?.getTime());
      expect(r2?.for_good).toBeNull();

      // Suspend -> ban -> barred_at unchanged, for_good still NULL.
      const b1 = await ban(staffServices, "s1", dSusp.id, { reason: "harassment" });
      expect(b1.answer).toBe("done");
      const r3 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r3?.barred_at?.getTime()).toBe(r1?.barred_at?.getTime());
      expect(r3?.for_good).toBeNull();

      // Lift to active -> barred_at cleared, ended is NULL again.
      const l1 = await lift(staffServices, "s1", dSusp.id);
      expect(l1.answer).toBe("done");
      const r4 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r4?.barred_at).toBeNull();
      expect(r4?.ended).toBeNull();

      // Second suspension -> new barred_at >= first.
      const s3 = await suspend(staffServices, "s1", dSusp.id, {
        reason: "spam",
        until: new Date(Date.now() + 3600_000),
      });
      expect(s3.answer).toBe("done");
      const r5 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r5?.barred_at).toBeInstanceOf(Date);
      expect(r5!.barred_at!.getTime()).toBeGreaterThanOrEqual(r1!.barred_at!.getTime());

      // 6. Delete while suspended -> asked_at sets endedForGood; lift closes it and keeps barred_at.
      const delSusp = await app.inject({
        method: "DELETE",
        url: "/v1/account",
        headers: { authorization: `Bearer ${dSusp.token}` },
      });
      expect(delSusp.statusCode).toBe(200);
      const r6 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r6?.asked_at).toBeInstanceOf(Date);
      expect(r6?.closed_at).toBeNull();
      expect(r6?.for_good?.getTime()).toBe(r6?.asked_at?.getTime());
      expect(r6?.barred_at?.getTime()).toBe(r5?.barred_at?.getTime());

      const l2 = await lift(staffServices, "s1", dSusp.id);
      expect(l2.answer).toBe("done");
      const r7 = await readEnded(suite.pool, l.id, dSusp.id);
      expect(r7?.closed_at).toBeInstanceOf(Date);
      expect(r7?.barred_at?.getTime()).toBe(r5?.barred_at?.getTime());
      expect(r7?.for_good?.getTime()).toBe(r6?.asked_at?.getTime());

      // 7. Direct ban -> barred_at sets ended, endedForGood stays NULL.
      const dBan = await people.register("ban_f1");
      await makeFriends(l, dBan);
      const b2 = await ban(staffServices, "s1", dBan.id, { reason: "rules" });
      expect(b2.answer).toBe("done");
      const rb = await readEnded(suite.pool, l.id, dBan.id);
      expect(rb?.ended).toBeInstanceOf(Date);
      expect(rb?.for_good).toBeNull();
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

describe("single definition guard for ended / barred_at", () => {
  it("only safety/erase/ended.ts combines barred_at with removed_at/closed_at/asked_at", async () => {
    const srcRoot = new URL("../../", import.meta.url).pathname;
    const files = await walkTs(srcRoot);
    const offenders: string[] = [];
    for (const file of files) {
      if (file.endsWith("/safety/erase/ended.ts")) continue;
      const text = await readFile(file, "utf8");
      if (/\bbarred_at\b/.test(text) && /\b(?:removed_at|closed_at|asked_at)\b/.test(text)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
