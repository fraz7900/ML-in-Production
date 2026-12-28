// Question 4: the rule of the base commit, word for word, against today's, over random lines of accounts: before the step, after
// it, after a lift, after the reports are gone, after the requests are deleted. The expected answer after a change is the old
// rule's own, asked in a transaction that makes the same change without the step and is rolled back.
import { randomUUID } from "node:crypto";
import { newOpaqueId } from "@yaarian/shared";
import { accountUsage } from "@src/auth/replace.ts";
import { eraseProfileStep } from "@src/safety/erase/profile-step.ts";
import { isolatedDatabase } from "@src/test-db.ts";

declare const describe: any, it: any, expect: any, beforeAll: any, afterAll: any;
const OLD = `(a.profile_set
  OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.sender = a.id)
  OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.recipient = a.id AND NOT r.held
    AND (r.status = 'accepted' OR (r.status = 'declined' AND a.status <> 'closed')))
  OR EXISTS (SELECT 1 FROM reports p WHERE p.reporter = a.id))`;
const oldUsage = (db: any, id: string) => db.query(`SELECT bool_or(a.id = $1 AND ${OLD}) AS used,
    (count(*) FILTER (WHERE a.created_at > now() - make_interval(days => $2) AND ${OLD}))::int AS recent
  FROM accounts a WHERE a.id = $1 OR a.line_id = (SELECT line_id FROM accounts WHERE id = $1)`, [id, 30]).then((r: any) => r.rows[0]);

let seed = Number(process.env.SEED ?? 20261228);
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

describe("used: the old rule and the new one", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const q = (text: string, args: unknown[] = []) => suite.pool.query(text, args as any[]);
  const all: { id: string; status: string }[] = [];
  const erased: string[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await q(`INSERT INTO erase_line VALUES (1, now() - interval '48 hours') ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
    for (let n = 0; n < 90; n++) {
      const lineId = randomUUID();
      const size = 1 + Math.floor(random() * 4);
      for (let k = 0; k < size; k++) {
        const status = k < size - 1 ? "closed" : pick(["closed", "active", "suspended", "banned"]);
        const id = newOpaqueId("acct");
        await q(`INSERT INTO accounts (id, handle, declared_adult, terms_version, profile_set, line_id, created_at, status, closed_at)
          VALUES ($1,$1,true,'2026-12-16',$2,$3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() - $4 * interval '1 hour' END, $5,
          CASE WHEN $5 = 'closed' THEN now() - $6 * interval '1 hour' END)`,
        [id, random() < 0.25, lineId, pick([null, 100, 690, 715, 725, 900]), status, pick([10, 671, 673, 700])]);
        if (status !== "active" && random() < 0.6) {
          await q("INSERT INTO account_erasures VALUES ($1, now() - $2 * interval '1 hour', now())", [id, pick([10, 673, 700])]);
        }
        all.push({ id, status });
      }
    }
    for (let n = 0; n < 260; n++) {
      const [a, b] = [pick(all).id, pick(all).id];
      if (a === b) continue;
      await q(`INSERT INTO friend_requests (id, sender, recipient, status, held, intro_prompt_id, created_at, expires_at)
        VALUES ($1,$2,$3,$4,$5,'hello',now(),now() + interval '14 days') ON CONFLICT DO NOTHING`,
      [randomUUID(), a, b, pick(["pending", "accepted", "declined", "declined", "cancelled", "expired"]), random() < 0.25]);
    }
    // Few senders of requests, so that the rest of the rule is seen too.
    await q(`DELETE FROM friend_requests WHERE sender IN (SELECT id FROM accounts WHERE hashtext(id) % 3 <> 0) AND status <> 'declined'
      AND hashtext(id) % 2 = 0`);
    for (let n = 0; n < 40; n++) {
      const [a, b] = [pick(all).id, pick(all).id];
      if (a !== b) await q(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
        VALUES ($1,$2,$3,'profile','other',now(),now() + interval '1 day')`, [randomUUID(), a, b]);
    }
  });
  afterAll(async () => { await suite?.close(); });

  const LIFT = `UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL WHERE status IN ('suspended','banned')
    AND EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = accounts.id)`;
  const expected = async (...changes: string[]) => {
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN");
      for (const change of changes) await client.query(change);
      const answers: Record<string, unknown> = {};
      for (const { id } of all) answers[id] = await oldUsage(client, id);
      return answers;
    } finally { await client.query("ROLLBACK"); client.release(); }
  };
  const now = async () => {
    const answers: Record<string, unknown> = {};
    for (const { id } of all) answers[id] = await accountUsage(suite.pool, id);
    return answers;
  };

  it("same answer and number in every state", async () => {
    const [plain, lifted, unreported] = [await expected(), await expected(LIFT), await expected(LIFT, "DELETE FROM reports")];
    expect(await now()).toEqual(plain);
    for (const { id } of all) if (await eraseProfileStep(suite.pool, id)) erased.push(id);
    const marks = (await q("SELECT status, used, count(*)::int AS n FROM accounts WHERE id = ANY($1) GROUP BY 1, 2 ORDER BY 1, 2", [erased])).rows;
    process.stdout.write(`[erased] ${erased.length} of ${all.length}: ${JSON.stringify(marks)}\n`);
    expect(erased.length).toBeGreaterThan(40);
    expect(await now()).toEqual(plain);
    await q(LIFT);
    expect(await now()).toEqual(lifted);
    await q("DELETE FROM reports");
    expect(await now()).toEqual(unreported);
    // S3 will delete old requests: an erased account keeps its answer without them, by the column alone.
    const before = Object.fromEntries(await Promise.all(erased.map(async (id) => [id, (await accountUsage(suite.pool, id)).used])));
    await q("DELETE FROM friend_requests");
    const after = Object.fromEntries(await Promise.all(erased.map(async (id) => [id, (await accountUsage(suite.pool, id)).used])));
    expect(after).toEqual(before);
  });
});
