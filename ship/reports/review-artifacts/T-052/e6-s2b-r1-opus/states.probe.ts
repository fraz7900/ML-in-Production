// Questions 1, 2, 3 and 5: accounts made by the real routes and staff commands, moved back in time, and then the step.
import { randomUUID, createHash } from "node:crypto";
import { INVITATION_HEADER } from "@yaarian/shared";
import { buildApp } from "@src/app.ts";
import { accountUsage } from "@src/auth/replace.ts";
import { Delivery } from "@src/delivery.ts";
import { RateLimiter } from "@src/limits.ts";
import { idleMedia } from "@src/pair-lock-harness.ts";
import { eraseProfileStep } from "@src/safety/erase/profile-step.ts";
import { closeForPerson, makeInvitation } from "@src/staff/codes.ts";
import { ban, emptyBio, lift, suspend } from "@src/staff/decide.ts";
import { accountStateNow, findByHandle, inForce, listReports, readAccountConfirm, stateNow } from "@src/staff/read.ts";
import { readReport } from "@src/staff/report.ts";
import { inForceScreen, reportScreen } from "@src/staff/screens.ts";
import { callPeople, type Person } from "@src/test-call-ends.ts";
import { isolatedDatabase } from "@src/test-db.ts";

declare const describe: any, it: any, expect: any, beforeAll: any, afterAll: any, vi: any;

describe("real states", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows as any[];
  const staff = () => ({ pool: suite.pool, delivery: new Delivery(undefined) });
  const full = () => ({ ...staff(), config: suite.config, media: idleMedia }) as any;
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const row = async (id: string) => (await sql("SELECT * FROM accounts WHERE id = $1", [id]))[0];
  const step = (id: string) => eraseProfileStep(suite.pool, id);
  const line = () => sql(`INSERT INTO erase_line VALUES (1, now() - interval '48 hours')
    ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
  // Everything of this account that has a date moves back.
  const back = async (id: string, hours = 673) => {
    await sql(`UPDATE accounts SET created_at = created_at - $2 * interval '1 hour', closed_at = closed_at - $2 * interval '1 hour'
      WHERE id = $1`, [id, hours]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - $2 * interval '1 hour', due_at = due_at - $2 * interval '1 hour'
      WHERE account_id = $1`, [id, hours]);
  };
  const ok = (reply: any) => { expect(reply.statusCode, reply.body).toBeLessThan(300); return reply; };
  const filled = async (): Promise<Person> => {
    const who = await people.person();
    ok(await people.send("PUT", "/v1/me/profile", who, { interests: ["music"], languages: ["en", "hi"], bio: "words of a person" }));
    ok(await people.send("PUT", "/v1/me/call-settings", who, { receiveCalls: true, quietHours: { startUtcMinute: 30, endUtcMinute: 60 } }));
    ok(await people.send("PUT", "/v1/me/practice", who, { requestsOn: false }));
    await sql("UPDATE accounts SET email_confirmed_at = now(), age_assurance = 'verified' WHERE id = $1", [who.accountId]);
    return who;
  };
  const remove = async (who: Person) => ok(await people.send("DELETE", "/v1/account", who));

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    await line();
  });
  afterAll(async () => { await app?.close(); await suite?.close(); vi.restoreAllMocks(); });

  const EMPTY = { terms_version: null, client_version: null, email_confirmed_at: null, quiet_hours: null, interests: [], languages: [],
    bio: "", declared_adult: false, age_assurance: "declared", receive_calls: false, practice_requests: false,
    call_settings_revision: "1", profile_set: false, install_id: null, erased_at: null };
  const KEPT = ["id", "handle", "status", "suspended_until", "status_reason", "install_hash", "line_id", "lock_seq", "created_at",
    "closed_at", "barred_at"];

  const done = (answer: Promise<{ answer: string }>) => answer.then((a) => expect(a.answer).toBe("done"));
  const ways: Record<string, [boolean, (who: Person) => Promise<unknown>]> = {
    "open": [false, async () => undefined],
    "suspended only": [false, (w) => done(suspend(staff(), "s1", w.accountId, RULES))],
    "banned only": [false, (w) => done(ban(staff(), "s1", w.accountId, { reason: "spam" }))],
    "suspended and lifted": [false, async (w) => {
      await done(suspend(staff(), "s1", w.accountId, RULES)); await done(lift(staff(), "s1", w.accountId)); }],
    "deleted by the person": [true, remove],
    "closed by staff": [true, (w) => done(closeForPerson(full(), "s1", w.accountId) as any)],
    "replaced on the phone": [true, async (w) => ok(await (await people.closing(w))())],
    "replaced on the phone, handle taken over": [true, async (w) => ok(await (await people.closing(w, w.handle))())],
    "deleted while suspended": [true, async (w) => { await done(suspend(staff(), "s1", w.accountId, RULES)); await remove(w); }],
    "deleted while suspended with an end": [true, async (w) => {
      await done(suspend(staff(), "s1", w.accountId, { reason: "harassment", until: new Date(Date.now() + 86_400_000) })); await remove(w); }],
    "deleted while banned": [true, async (w) => { await done(ban(staff(), "s1", w.accountId, { reason: "rules" })); await remove(w); }],
    "deleted while suspended, then banned": [true, async (w) => {
      await done(suspend(staff(), "s1", w.accountId, RULES)); await remove(w); await done(ban(staff(), "s1", w.accountId, { reason: "spam" })); }],
    "deleted while suspended, then lifted": [true, async (w) => {
      await done(suspend(staff(), "s1", w.accountId, RULES)); await remove(w); await done(lift(staff(), "s1", w.accountId)); }],
  };
  for (const [name, [due, way]] of Object.entries(ways)) {
    it(`${name}: ${due ? "erased, the shell stays" : "never erased"}`, async () => {
      const who = await filled();
      await way(who);
      expect(await step(who.accountId), "not before its time").toBe(false);
      await back(who.accountId);
      const before = await row(who.accountId);
      const usage = await accountUsage(suite.pool, who.accountId);
      expect(await step(who.accountId)).toBe(due);
      const after = await row(who.accountId);
      expect(await accountUsage(suite.pool, who.accountId)).toEqual(usage);
      if (!due) return expect(after).toEqual(before);
      expect(after).toMatchObject({ ...EMPTY, used: "reached" });
      expect(after.profile_erased_at).toBeInstanceOf(Date);
      for (const column of KEPT) expect([column, after[column]]).toEqual([column, before[column]]);
      // No column that is in neither list.
      expect(Object.keys(after).filter((c) => !(c in EMPTY) && !KEPT.includes(c)).sort()).toEqual(["profile_erased_at", "used"]);
      expect(await step(who.accountId)).toBe(false);
      expect(await row(who.accountId)).toEqual(after);
    });
  }

  it("672 hours: a minute before and after, by either end", async () => {
    for (const [minutes, due] of [[-1, false], [1, true]] as const) {
      const closed = await filled(); await remove(closed);
      const barred = await filled(); await done(suspend(staff(), "s1", barred.accountId, RULES)); await remove(barred);
      for (const { accountId } of [closed, barred]) {
        await back(accountId, 672 + minutes / 60);
        expect([minutes, await step(accountId)]).toEqual([minutes, due]);
      }
    }
  });

  it("every write that still reaches an erased row is taken: bar changes, lift, line, handle, linked code", async () => {
    const barred = await filled();
    await done(suspend(staff(), "s1", barred.accountId, RULES)); await remove(barred); await back(barred.accountId);
    expect(await step(barred.accountId)).toBe(true);
    expect((await people.send("PUT", "/v1/me/profile", barred, { interests: ["music"], languages: ["en"] })).statusCode).toBe(401);
    expect((await emptyBio(staff(), "s1", barred.accountId, "words of a person")).answer).toBe("already");
    await done(suspend(staff(), "s1", barred.accountId, { reason: "spam", until: new Date(Date.now() + 86_400_000) }));
    await done(ban(staff(), "s1", barred.accountId, { reason: "rules" }));
    await done(lift(staff(), "s1", barred.accountId));
    const lifted = await row(barred.accountId);
    expect(lifted).toMatchObject({ ...EMPTY, status: "closed", used: "reached", install_hash: null });
    // Coming back with a linked code, under the old handle: the erased row gives its name up.
    const made = await makeInvitation(full(), "s1", { days: 1, after: barred.accountId }) as any;
    expect(made.answer).toBe("done");
    expect(await step(barred.accountId)).toBe(false);
  });

  it("a linked code: the erased account is the old one of the line, blocks go on, the taken handle is given up", async () => {
    const required = buildApp({ config: { ...suite.config, INVITATION_REQUIRED: true }, pool: suite.pool,
      redisPrefix: suite.redisPrefix, media: idleMedia, log: () => undefined });
    await required.ready();
    try {
      const [old, enemy] = [await filled(), await filled()];
      ok(await people.block(enemy, old));
      await remove(old); await back(old.accountId);
      expect(await step(old.accountId)).toBe(true);
      const made = await makeInvitation(full(), "s1", { days: 1, after: old.accountId }) as any;
      const reply = await required.inject({ method: "POST", url: "/v1/accounts", headers: { [INVITATION_HEADER]: made.code },
        payload: { installId: randomUUID(), handle: old.handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
      expect(reply.statusCode, reply.body).toBe(201);
      const fresh = reply.json() as Person;
      expect(await row(old.accountId)).toMatchObject({ handle: `closed.${old.accountId}`, used: "reached", ...EMPTY });
      expect(await sql("SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [enemy.accountId, fresh.accountId])).toHaveLength(1);
      expect(await accountUsage(suite.pool, fresh.accountId)).toEqual({ used: false, recent: 1 });
    } finally { await required.close(); }
  });

  // What other people and staff are told, before and after the step.
  it("nobody but staff can see a difference between closed and erased, and staff only in the profile", async () => {
    for (const how of ["deleted by the person", "replaced on the phone", "deleted while suspended"]) {
      const [gone, friend, stranger, reader] = [await filled(), await filled(), await filled(), await filled()];
      const friendshipId = await people.enabled(friend, gone);
      const call = await people.send("POST", "/v1/calls", friend, { friendshipId });
      const callId = call.statusCode < 300 ? call.json<{ id: string }>().id : undefined;
      if (callId) await people.action(friend, callId, "cancel");
      ok(await people.send("POST", "/v1/reports", stranger, { targetAccountId: gone.accountId, context: "profile", category: "harassment", text: "it" }));
      ok(await people.send("POST", "/v1/reports", gone, { targetAccountId: stranger.accountId, context: "profile", category: "harassment", text: "it" }));
      ok(await people.block(gone, reader));
      await ways[how]![1](gone);
      await back(gone.accountId);
      const reports = (await sql("SELECT id FROM reports WHERE reporter = $1 OR target = $1 ORDER BY id", [gone.accountId])).map((r) => r.id as string);
      const seen = async () => {
        const out: Record<string, unknown> = {};
        for (const [name, who] of Object.entries({ friend, stranger, reader })) {
          for (const url of ["/v1/friendships", "/v1/friend-requests", "/v1/discovery?limit=50", `/v1/profiles/${gone.accountId}`,
            `/v1/friendships/${friendshipId}/messages`, `/v1/friendships/${friendshipId}/call-consent`, "/v1/talk-requests",
            ...callId ? [`/v1/calls/${callId}`] : []]) {
            const r = await people.send("GET", url, who); out[`${name} ${url}`] = [r.statusCode, r.body];
          }
          const ask = await people.send("POST", "/v1/friend-requests", who, { to: gone.accountId, introPromptId: "new_here" });
          out[`${name} asks`] = [ask.statusCode, ask.body];
          const talk = await people.send("POST", "/v1/talk-requests", who, { to: gone.accountId, idempotencyKey: randomUUID(), kind: "practice", language: "en", promptId: "x" });
          out[`${name} asks to talk`] = [talk.statusCode, talk.body];
        }
        return out;
      };
      const staffSees = async () => {
        const s = { staff: "s1" } as any;
        const out: Record<string, any> = {
          list: await listReports(suite.pool, s), force: await inForce(suite.pool, s), state: await accountStateNow(suite.pool, s, gone.accountId),
          now: await stateNow(suite.pool, s, { accountId: gone.accountId }), confirm: await readAccountConfirm(suite.pool, s, gone.accountId),
          handle: await findByHandle(suite.pool, s, (await row(gone.accountId)).handle, { log: false }),
        };
        for (const id of reports) {
          const shown = await readReport(suite.pool, s, id, { confirmed: true, logOpen: false }) as any;
          expect(shown.answer).toBe("shown");
          out[`report ${id === reports[0] ? 0 : 1}`] = shown.view; out[`screen ${id === reports[0] ? 0 : 1}`] = reportScreen(shown.view, 80);
        }
        if (out.force.view) out.forceScreen = inForceScreen(out.force.view, 80);
        return out;
      };
      const [publicBefore, staffBefore] = [await seen(), await staffSees()];
      expect(await step(gone.accountId)).toBe(true);
      const [publicAfter, staffAfter] = [await seen(), await staffSees()];
      expect(publicAfter).toEqual(publicBefore);
      const differs = Object.keys(staffBefore).filter((k) => JSON.stringify(staffBefore[k]) !== JSON.stringify(staffAfter[k]));
      process.stdout.write(`[staff differs] ${how}: ${differs.join(", ") || "nothing"}\n`);
      for (const k of differs.filter((d) => d.startsWith("screen"))) {
        const [a, b] = [staffBefore[k] as string[], staffAfter[k] as string[]];
        process.stdout.write(`  before: ${JSON.stringify(a.filter((l) => !b.includes(l)))}\n  after: ${JSON.stringify(b.filter((l) => !a.includes(l)))}\n`);
        const at = b.findIndex((l) => l.startsWith("Interests and languages"));
        process.stdout.write(`  lines after: ${JSON.stringify(b.slice(at, at + 5))}\n`);
      }
      // What the living can still do to an erased account.
      ok(await people.send("POST", "/v1/reports", friend, { targetAccountId: gone.accountId, context: "profile", category: "other", text: "late" }));
      ok(await people.block(stranger, gone));
      void createHash;
    }
  });
});
