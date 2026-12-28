// Questions 3 and 6: real connections, both orders. A trigger of this schema alone keeps the step inside its UPDATE for a while.
import { randomUUID } from "node:crypto";
import { INVITATION_HEADER } from "@yaarian/shared";
import { buildApp } from "@src/app.ts";
import { Delivery } from "@src/delivery.ts";
import { RateLimiter } from "@src/limits.ts";
import { idleMedia } from "@src/pair-lock-harness.ts";
import { eraseProfileStep } from "@src/safety/erase/profile-step.ts";
import { makeInvitation } from "@src/staff/codes.ts";
import { ban, lift, suspend } from "@src/staff/decide.ts";
import { callPeople, type Person } from "@src/test-call-ends.ts";
import { isolatedDatabase } from "@src/test-db.ts";

declare const describe: any, it: any, expect: any, beforeAll: any, afterAll: any, vi: any;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the step beside other writers", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const q = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args as any[])).rows as any[];
  const staff = () => ({ pool: suite.pool, delivery: new Delivery(undefined) });
  const row = async (id: string) => (await q("SELECT * FROM accounts WHERE id = $1", [id]))[0];
  const step = (id: string) => eraseProfileStep(suite.pool, id);
  const slow = (on: boolean) => q(on ? "ALTER TABLE accounts ENABLE TRIGGER slow_step" : "ALTER TABLE accounts DISABLE TRIGGER slow_step");
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const gone = async (barred: boolean): Promise<Person> => {
    const who = await people.person();
    await people.send("PUT", "/v1/me/profile", who, { interests: ["music"], languages: ["en"], bio: "words of a person" });
    if (barred) await suspend(staff(), "s1", who.accountId, RULES);
    expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
    await q(`UPDATE accounts SET created_at = created_at - interval '673 hours', closed_at = closed_at - interval '673 hours' WHERE id = $1`, [who.accountId]);
    await q("UPDATE account_erasures SET asked_at = asked_at - interval '673 hours' WHERE account_id = $1", [who.accountId]);
    return who;
  };
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: { ...suite.config, INVITATION_REQUIRED: false }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    await q(`INSERT INTO erase_line VALUES (1, now() - interval '48 hours') ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
    await q(`CREATE FUNCTION slow_step() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.6); RETURN NEW; END $$`);
    await q("CREATE TRIGGER slow_step AFTER UPDATE OF profile_erased_at ON accounts FOR EACH ROW EXECUTE FUNCTION slow_step()");
    await slow(false);
  });
  afterAll(async () => { await app?.close(); await suite?.close(); vi.restoreAllMocks(); });

  // Holds what `hold` took on another connection while `work` runs.
  const held = async (hold: string, id: string, work: () => Promise<unknown>) => {
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN"); await client.query(hold, [id]);
      await work();
      await client.query("COMMIT");
    } finally { client.release(); }
  };
  const refusedInTime = async (id: string) => {
    const started = performance.now();
    const error = await step(id).then(() => undefined, (e: unknown) => e as { code?: string });
    const took = performance.now() - started;
    process.stdout.write(`[refused] ${error?.code} after ${Math.round(took)} ms\n`);
    expect(error?.code).toBe("55P03");
    expect(took).toBeLessThan(700);
  };

  it("another's shared key, or a write of the row that began first, holds the step off; afterwards it finds everything", async () => {
    for (const hold of ["SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE id = $1",
      // Writers that take no account key hold the row alone: the last words of such a one are erased too.
      "UPDATE accounts SET interests = '{chess}', bio = 'written late', profile_set = true, receive_calls = true, call_settings_revision = 7 WHERE id = $1"]) {
      const { accountId } = await gone(false);
      await held(hold, accountId, () => refusedInTime(accountId));
      expect((await row(accountId)).profile_erased_at).toBeNull();
      expect(await step(accountId)).toBe(true);
      expect(await row(accountId)).toMatchObject({ bio: "", interests: [], used: "reached", profile_set: false });
    }
  });

  it("a write that commits while the step waits for the row is read by the step", async () => {
    const { accountId } = await gone(false);
    await q("UPDATE accounts SET profile_set = false, bio = '' WHERE id = $1", [accountId]);
    let answer: Promise<boolean> | undefined;
    await held("UPDATE accounts SET bio = 'written late', profile_set = true WHERE id = $1", accountId, async () => { answer = step(accountId); await wait(100); });
    expect(await answer).toBe(true);
    expect(await row(accountId)).toMatchObject({ bio: "", used: "reached", profile_set: false });
  });

  it("lift, ban, a linked return and a second step that come while the step writes: they wait, and nothing comes back", async () => {
    const [a, b, c, d] = [await gone(true), await gone(true), await gone(false), await gone(false)];
    const made = await makeInvitation({ ...staff(), config: suite.config, media: idleMedia } as any, "s1", { days: 1, after: c.accountId }) as any;
    await slow(true);
    const steps = [a, b, c, d].map(({ accountId }) => step(accountId));
    await wait(150);
    const required = buildApp({ config: { ...suite.config, INVITATION_REQUIRED: true }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, log: () => undefined });
    await required.ready();
    try {
      const [lifted, banned, back, second] = await Promise.all([lift(staff(), "s1", a.accountId),
        ban(staff(), "s1", b.accountId, { reason: "spam" }),
        required.inject({ method: "POST", url: "/v1/accounts", headers: { [INVITATION_HEADER]: made.code }, payload: { installId: randomUUID(),
          handle: c.handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } }),
        step(d.accountId).then(String, (e: any) => e.code)]);
      expect(await Promise.all(steps)).toEqual([true, true, true, true]);
      expect([lifted.answer, banned.answer, back.statusCode]).toEqual(["done", "done", 201]);
      expect(["55P03", "false"]).toContain(second);
      expect(await row(a.accountId)).toMatchObject({ status: "closed", bio: "", terms_version: null, used: "reached" });
      expect(await row(b.accountId)).toMatchObject({ status: "banned", status_reason: "spam", bio: "", terms_version: null });
      expect(await row(c.accountId)).toMatchObject({ handle: `closed.${c.accountId}`, bio: "", terms_version: null });
      expect((await row(back.json().accountId)).used).toBe("no");
    } finally { await required.close(); await slow(false); }
  });

  it("the other order: the step waits for a lift and still erases by the first end", async () => {
    const who = await gone(true);
    let answer: Promise<boolean> | undefined;
    await held("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", who.accountId, async () => { answer = step(who.accountId); await wait(80); });
    expect(await answer).toBe(true);
    const other = await gone(true);
    expect((await lift(staff(), "s1", other.accountId)).answer).toBe("done");
    expect((await row(other.accountId)).closed_at.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(await step(other.accountId)).toBe(true);
  });

  it("nothing outside is waited for: others can refer to the erased row while the step writes", async () => {
    const [who, other] = [await gone(false), await people.person()];
    await slow(true);
    const running = step(who.accountId);
    await wait(100);
    const started = performance.now();
    // A foreign key check on the row takes KEY SHARE only.
    await q("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [other.accountId, who.accountId]);
    expect(performance.now() - started).toBeLessThan(300);
    expect(await running).toBe(true);
    await slow(false);
  });
});
