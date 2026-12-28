import { randomUUID } from "node:crypto";
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { accountUsage } from "../../auth/replace.js";
import { lockAccountForStatus, one, transact } from "../../db.js";
import { Delivery } from "../../delivery.js";
import { lift } from "../../staff/decide.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseMap } from "./map.js";
import { eraseProfileStep } from "./profile-step.js";

describe.skipIf(skipDbTests)("profile erasure step", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite?.close(); });
  beforeEach(async () => { await line(0); });
  const query = (sql: string, args: unknown[] = []) => suite.pool.query(sql, args);
  const step = (id: string) => eraseProfileStep(suite.pool, id);
  const accountRow = async (id: string) => (await one(suite.pool, "SELECT * FROM accounts WHERE id = $1", [id]))!;
  const line = (offset: number) => query(`INSERT INTO erase_line (id, line) VALUES (1, now() - interval '48 hours' + $1 * interval '1 hour')
    ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`, [offset]);
  const asked = (id: string, hours: number) => query(`INSERT INTO account_erasures (account_id, asked_at, due_at)
    SELECT $1, ended, ended + interval '720 hours' FROM (SELECT now() - $2 * interval '1 hour' AS ended) t`, [id, hours]);

  async function seed(status = "closed", hours = 673, profile = false) {
    const id = newOpaqueId("acct");
    await query(`INSERT INTO accounts (id, handle, declared_adult, terms_version, age_assurance, client_version,
      interests, languages, bio, quiet_hours, receive_calls, practice_requests, call_settings_revision, profile_set,
      email_confirmed_at, line_id, created_at, status, closed_at, suspended_until, status_reason, install_hash)
      VALUES ($1, $1, true, '2026-12-16', 'verified', '1.2.3', ARRAY['music'], ARRAY['en'], 'Profile to clear',
        '{"startUtcMinute":30,"endUtcMinute":60}', true, true, 9, $4, now(), gen_random_uuid(),
        now() - interval '700 hours', $2, CASE WHEN $2 = 'closed' THEN now() - $3 * interval '1 hour' END,
        CASE WHEN $2 = 'suspended' THEN now() + interval '24 hours' END,
        CASE WHEN $2 IN ('suspended', 'banned') THEN 'rules' END,
        CASE WHEN $2 IN ('suspended', 'banned') THEN $1 END)`, [id, status, hours, profile]);
    return id;
  }

  it.each([["the line", 674, -4], ["the database clock", 670, 4], ["a missing line", 674, null]] as const)(
    "waits for %s", async (_clock, hours, offset) => {
      const id = await seed("closed", hours);
      if (offset === null) await query("DELETE FROM erase_line");
      else await line(offset);
      expect(await step(id)).toBe(false);
      expect((await accountRow(id)).bio).toBe("Profile to clear");
      await query("UPDATE accounts SET closed_at = now() - interval '674 hours' WHERE id = $1", [id]);
      await line(0);
      expect(await step(id)).toBe(true);
    });

  it.each([[673, 2], [2, 673]])("uses the earlier end (%s, %s hours ago)", async (closed, requested) => {
    const id = await seed("closed", closed);
    await asked(id, requested);
    expect(await step(id)).toBe(true);
  });

  // F-T-052-1400: 672 hours, to the minute, by either end. The line stands 48 hours back, so the database clock decides.
  it.each([["closed_at", -1], ["closed_at", 1], ["asked_at", -1], ["asked_at", 1]] as const)(
    "starts at 672 hours by %s (%s minutes off)", async (end, minutes) => {
      const hours = 672 + minutes / 60;
      const id = await seed(end === "closed_at" ? "closed" : "suspended", hours);
      if (end === "asked_at") await asked(id, hours);
      expect(await step(id)).toBe(minutes > 0);
    });

  // F-T-052-1401: what the map calls emptied or reset is what the step leaves so. A new column with such a word is red
  // here until it has its value below, and then until the step gives it that value.
  it("leaves each column that the map calls emptied or reset with its erased value", async () => {
    const erased = {
      interests: [], languages: [], bio: "", quiet_hours: null, client_version: null, email_confirmed_at: null,
      terms_version: null, declared_adult: false, receive_calls: false, practice_requests: false,
      call_settings_revision: "1", profile_set: false, age_assurance: "declared",
      // Never anything else: migration 029 checks `install_id IS NULL`, and its trigger moves a value to install_hash.
      install_id: null,
    };
    const marked = eraseMap.accounts!.columns.filter(([, word]) => word === "emptied" || word === "reset")
      .flatMap(([columns]) => columns);
    expect([...marked].sort()).toEqual(Object.keys(erased).sort());
    const id = await seed("closed", 673, true);
    const before = await accountRow(id);
    // The row holds something in each of them, or the step could leave one as it was, unseen.
    for (const column of marked) if (column !== "install_id") expect(before[column], column).not.toEqual(erased[column as keyof typeof erased]);
    expect(await step(id)).toBe(true);
    const after = await accountRow(id);
    expect(Object.fromEntries(marked.map((column) => [column, after[column]]))).toEqual(erased);
  });

  it("holds the account key before attempting the write", async () => {
    const id = await seed();
    await transact(suite.pool, async (db) => {
      expect(await lockAccountForStatus(db, id)).toBeDefined();
      await expect(step(id)).rejects.toMatchObject({ code: "55P03" });
    });
    expect((await accountRow(id)).bio).toBe("Profile to clear");
    expect(await step(id)).toBe(true);
  });

  it("keeps a barred account's shell and allows staff to lift it into closed", async () => {
    const id = await seed("suspended", 673, true);
    expect(await step(id)).toBe(false);
    await asked(id, 673);
    const before = await accountRow(id);
    expect(await step(id)).toBe(true);
    const after = await accountRow(id);
    expect(after).toMatchObject({
      status: before.status, status_reason: before.status_reason, suspended_until: before.suspended_until,
      install_hash: before.install_hash, barred_at: before.barred_at, handle: before.handle, line_id: before.line_id,
      lock_seq: before.lock_seq, created_at: before.created_at, used: "reached", profile_erased_at: expect.any(Date), erased_at: null,
      bio: "", terms_version: null, client_version: null, email_confirmed_at: null, interests: [], languages: [], quiet_hours: null,
      declared_adult: false, age_assurance: "declared", receive_calls: false, practice_requests: false,
      call_settings_revision: "1", profile_set: false,
    });
    expect(await step(id)).toBe(false);
    expect(await accountRow(id)).toEqual(after);
    const delivery = new Delivery(undefined);
    expect(await lift({ pool: suite.pool, delivery }, "s1", id)).toMatchObject({ answer: "done" });
    expect(await accountRow(id)).toMatchObject({ status: "closed", install_hash: null, suspended_until: null, status_reason: null,
      used: "reached", profile_erased_at: after.profile_erased_at });
  });

  it.each([
    ["untouched", "closed", null, false, "no", false],
    ["profile seen", "closed", null, true, "reached", true],
    ["sent held request", "closed", "sent", false, "reached", true],
    ["accepted incoming", "closed", "accepted", false, "reached", true],
    ["declined before closing", "closed", "declined", false, "no", false],
    ["declined while barred", "suspended", "declined", false, "answered", true],
    ["held declined while barred", "suspended", "held", false, "no", false],
    ["pending incoming", "suspended", "pending", false, "no", false],
    ["report only", "closed", "report", false, "no", true],
  ] as const)("keeps the registration answer and recent count for %s", async (_label, status, activity, profile, saved, used) => {
    const id = await seed(status, 673, profile);
    const peer = await seed("active");
    if (status !== "closed") await asked(id, 673);
    if (activity === "report") {
      await query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
        VALUES ($1,$2,$3,'profile','other',now(),now() + interval '1 day')`, [randomUUID(), id, peer]);
    } else if (activity) {
      const [sender, recipient] = activity === "sent" ? [id, peer] : [peer, id];
      const state = activity === "sent" ? "pending" : activity === "held" ? "declined" : activity;
      await query(`INSERT INTO friend_requests (id, sender, recipient, status, held, intro_prompt_id, created_at, expires_at)
        VALUES ($1,$2,$3,$4,$5,'hello',now(),now() + interval '14 days')`,
      [randomUUID(), sender, recipient, state, activity === "sent" || activity === "held"]);
    }
    const answer = { used, recent: Number(used) };
    expect(await accountUsage(suite.pool, id)).toEqual(answer);
    expect(await step(id)).toBe(true);
    expect(await accountUsage(suite.pool, id)).toEqual(answer);
    expect((await accountRow(id)).used).toBe(saved);
    if (activity === "report") {
      await query("DELETE FROM reports WHERE reporter = $1", [id]);
      expect(await accountUsage(suite.pool, id)).toEqual({ used: false, recent: 0 });
    }
    if (saved === "answered") {
      expect(await lift({ pool: suite.pool, delivery: new Delivery(undefined) }, "s1", id)).toMatchObject({ answer: "done" });
      expect(await accountUsage(suite.pool, id)).toEqual({ used: false, recent: 0 });
      expect((await accountRow(id)).used).toBe("answered");
    }
  });

  it("keeps an existing usage mark and does nothing on replay", async () => {
    const id = await seed();
    await query("UPDATE accounts SET used = 'reached' WHERE id = $1", [id]);
    expect(await step(id)).toBe(true);
    const erased = await accountRow(id);
    expect(erased.used).toBe("reached");
    const replayed = await step(id);
    expect(await accountRow(id)).toEqual(erased);
    expect(replayed).toBe(false);
  });

  it("requires terms before erasure, and refuses completion or nonempty fields on the wrong row", async () => {
    const id = await seed();
    const violates = (assignment: string, constraint: string) =>
      expect(query(`UPDATE accounts SET ${assignment} WHERE id = $1`, [id]).then(({ rowCount }) => ({ assignment, rowCount })))
        .rejects.toMatchObject({ code: "23514", constraint });
    await violates("terms_version = NULL", "accounts_profile_erased_check");
    await violates("erased_at = now()", "accounts_erased_check");
    expect(await step(id)).toBe(true);
    for (const assignment of [
      "terms_version = '2026-12-16'", "client_version = '1.0.0'", "email_confirmed_at = now()",
      "interests = ARRAY['music']", "languages = ARRAY['en']", "bio = 'text'", "quiet_hours = '{}'",
      "declared_adult = true", "age_assurance = 'verified'", "receive_calls = true", "practice_requests = true",
      "call_settings_revision = 2", "profile_set = true",
    ]) await violates(assignment, "accounts_profile_erased_check");
    await expect(query("UPDATE accounts SET erased_at = now() WHERE id = $1", [id])).resolves.toMatchObject({ rowCount: 1 });
  });
});
