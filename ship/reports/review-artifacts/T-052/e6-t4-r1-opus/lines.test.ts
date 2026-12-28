// Opus review of T-052 T4, question 1: is somebody ever not asked who may have known one of the two?
// Real routes for registering, replacing, deleting, closing, lifting; the real small cleaning and profile step; the last step
// (S6, not built) as e6-design section 5 has it: only the friendships of an account whose profile is erased, after that commit.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { runSmallCleanOnce } from "../../projects/yaarian/services/backend/src/auth/small-clean.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { eraseProfileStep } from "../../projects/yaarian/services/backend/src/safety/erase/profile-step.js";
import { closeForPerson, makeInvitation } from "../../projects/yaarian/services/backend/src/staff/codes.js";
import { lift, suspend } from "../../projects/yaarian/services/backend/src/staff/decide.js";
import { lineOf } from "../../projects/yaarian/services/backend/src/staff/read.js";
import { declineReport, readReport } from "../../projects/yaarian/services/backend/src/staff/report.js";
import { callPeople, type Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("question 1: the ways an account goes, and what lineOf still finds", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let invited: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const services = () => ({ pool: suite.pool, delivery: new Delivery(undefined), config: suite.config, media: idleMedia }) as never;

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    const base = { pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: false, log: () => undefined };
    app = buildApp({ ...base, config: suite.config });
    invited = buildApp({ ...base, config: { ...suite.config, INVITATION_REQUIRED: true } });
    await app.ready();
    await invited.ready();
    people = callPeople(app, suite.pool);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await invited?.close();
    await suite?.close();
    vi.restoreAllMocks();
  }, 30_000);

  const line = async (id: string) => {
    const db = await suite.pool.connect();
    try { return (await lineOf(db, id)).sort(); } finally { db.release(); }
  };
  const friends = async (a: string, b: string) => {
    const [first, second] = [a, b].sort();
    await sql("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now() - interval '700 hours')",
      [`fshp_${randomUUID().replaceAll("-", "").slice(0, 24)}`, first, second]);
  };
  const report = async (by: string, about: string) => {
    const id = `rpt_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
    await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '700 hours')`, [id, by, about]);
    return id;
  };
  const phone = async (who: Person) => {
    const installId = randomUUID();
    await sql("UPDATE accounts SET install_hash = $2 WHERE id = $1",
      [who.accountId, createHash("sha256").update(installId).digest("hex")]);
    return installId;
  };
  let n = 0;
  const register = async (server: typeof app, installId: string, headers: Record<string, string> = {}) => {
    const reply = await server.inject({ method: "POST", url: "/v1/accounts", headers, payload: { installId, handle: `again_${++n}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(reply.statusCode, reply.body).toBe(201);
    return reply.json<{ accountId: string }>().accountId;
  };
  const remove = async (who: Person) =>
    expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);

  // Each returns the account that a report may name afterwards: the same one, or its successor.
  const WAYS: Record<string, (old: Person) => Promise<{ named: string; linked: boolean }>> = {
    "deleted by the person": async (old) => { await remove(old); return { named: old.accountId, linked: true }; },
    "replaced on the same phone": async (old) => {
      const reply = await (await people.closing(old, `next_${++n}`))();
      expect(reply.statusCode).toBe(201);
      return { named: reply.json<{ accountId: string }>().accountId, linked: true };
    },
    "deleted, then back with a linked code": async (old) => {
      const installId = await phone(old);
      await remove(old);
      const made = await makeInvitation(services(), "s1", { days: 1, after: old.accountId });
      if (made.answer !== "done") throw new Error(made.answer);
      const named = await register(invited, installId, { "Invitation-Code": String(made.code).replaceAll(" ", "") });
      expect(await sql("SELECT 1 FROM invitations")).toEqual([]);
      return { named, linked: true };
    },
    "closed by staff, then back with a linked code": async (old) => {
      const installId = await phone(old);
      expect((await closeForPerson(services(), "s1", old.accountId)).answer).toBe("done");
      const made = await makeInvitation(services(), "s1", { days: 1, after: old.accountId });
      if (made.answer !== "done") throw new Error(made.answer);
      return { named: await register(invited, installId, { "Invitation-Code": String(made.code).replaceAll(" ", "") }), linked: true };
    },
    "deleted while suspended, still suspended": async (old) => {
      expect((await suspend(services(), "s1", old.accountId, { reason: "rules", until: "until_lifted" })).answer).toBe("done");
      // The suspension ended the sign-in; the deletion of a suspended account needs one.
      await sql(`INSERT INTO sessions VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2, now() + interval '1 day')
        ON CONFLICT DO NOTHING`, [old.sessionToken, old.accountId]);
      await remove(old);
      expect((await sql("SELECT status FROM accounts WHERE id = $1", [old.accountId]))[0].status).toBe("suspended");
      return { named: old.accountId, linked: true };
    },
    "deleted while suspended, then lifted": async (old) => {
      const result = await WAYS["deleted while suspended, still suspended"]!(old);
      expect((await lift(services(), "s1", old.accountId)).answer).toBe("done");
      return result;
    },
    // No code and no replacement: nothing links the two accounts, today neither.
    "deleted, then registers as a stranger": async (old) => {
      const installId = await phone(old);
      await remove(old);
      return { named: await register(app, installId), linked: false };
    },
  };
  const age = async (id: string) => {
    await sql(`INSERT INTO erase_line (id, line) VALUES (1, now() - interval '48 hours')
      ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
    await sql("UPDATE accounts SET created_at = now() - interval '800 hours', closed_at = CASE WHEN closed_at IS NOT NULL THEN now() - interval '673 hours' END WHERE id = $1", [id]);
    await sql(`UPDATE account_erasures SET asked_at = now() - interval '673 hours', due_at = now() + interval '47 hours',
      sign_in_kept_until = CASE WHEN sign_in_kept_until IS NOT NULL THEN now() - interval '649 hours' END WHERE account_id = $1`, [id]);
    await sql("UPDATE invitations SET expires_at = now() - interval '600 hours', created_at = now() - interval '660 hours'");
    // Every record that helps a deletion or a registration is gone after this.
    await runSmallCleanOnce(suite.pool, (code) => { throw new Error(code); });
    expect(await sql("SELECT 1 FROM account_erasures WHERE sign_in_hash IS NOT NULL AND account_id = $1", [id])).toEqual([]);
    expect(await sql("SELECT 1 FROM invitations")).toEqual([]);
  };
  // S6: rows of an account whose profile is erased.
  const lastStep = (id: string) => sql(`WITH f AS (SELECT id FROM friendships WHERE $1 IN (account_a, account_b)
      AND EXISTS (SELECT 1 FROM accounts WHERE id = $1 AND profile_erased_at IS NOT NULL)),
    c AS (DELETE FROM consent_owners WHERE friendship_id IN (SELECT id FROM f)),
    p AS (DELETE FROM pair_notice WHERE friendship_id IN (SELECT id FROM f)) SELECT count(*)::int FROM f`, [id])
    .then(() => sql(`DELETE FROM friendships WHERE $1 IN (account_a, account_b)
      AND EXISTS (SELECT 1 FROM accounts WHERE id = $1 AND profile_erased_at IS NOT NULL) RETURNING id`, [id]));

  describe.each(Object.keys(WAYS))("%s", (way) => {
    it.each(["reported", "reporter", "reader"] as const)("the old friend is the %s", async (side) => {
      const [old, other, third] = [await people.person(), await people.person(), await people.person()];
      await friends(old.accountId, other.accountId);
      const { named, linked } = await WAYS[way]!(old);
      // The reader is `other`, or (side "reader") the successor of `old`; then `other` is the one reported.
      const account = side === "reader" ? named : other.accountId;
      const by = side === "reported" ? third.accountId : side === "reporter" ? named : third.accountId;
      const about = side === "reported" ? named : side === "reporter" ? third.accountId : other.accountId;
      const id = await report(by, about);
      const reader = { staff: "s1", account };
      const ask = async () => (await readReport(suite.pool, reader, id)).answer;
      const before = await ask();
      const lineBefore = await line(named);
      expect(lineBefore.includes(old.accountId)).toBe(linked);

      await age(old.accountId);
      expect(await eraseProfileStep(suite.pool, old.accountId)).toBe(true);
      expect(await line(named)).toEqual(lineBefore);
      expect(await line(old.accountId)).toEqual(linked ? lineBefore : [old.accountId]);
      expect(await ask()).toBe(before); // the row is still there

      expect(await lastStep(old.accountId)).toHaveLength(1);
      expect(await line(named)).toEqual(lineBefore);
      const after = await ask();
      console.log(JSON.stringify({ way, side, before, after, linked }));
      if (before === "reader_gone") expect(after).toBe("reader_gone");
      else expect([before, after]).toEqual(linked ? ["you_know_them", "cannot_tell"] : ["shown", "shown"]);
      if (after === "cannot_tell") expect(await declineReport(suite.pool, reader, id)).toEqual({ answer: "noted" });
    });
  });

  it("control: rows that go while no profile is erased leave the reader unasked (what S6 must never do)", async () => {
    const [old, other, third] = [await people.person(), await people.person(), await people.person()];
    await friends(old.accountId, other.accountId);
    await remove(old);
    const id = await report(third.accountId, old.accountId);
    const reader = { staff: "s1", account: other.accountId };
    expect((await readReport(suite.pool, reader, id)).answer).toBe("you_know_them");
    expect(await lastStep(old.accountId)).toHaveLength(0);
    await sql("DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships");
    expect((await readReport(suite.pool, reader, id)).answer).toBe("shown");
  });
});
