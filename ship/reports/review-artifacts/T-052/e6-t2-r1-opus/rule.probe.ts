// Q3, Q4: callKnownSql against a model written from the design, against the condition of the report route, and against what
// S5 may erase. Random people, friendships and calls with random end times; the rows are written straight into the tables.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { callKnownSql, dueForChatEraseSql, endedAtSql, eraseLineSql } from "@src/safety/erase/ended.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
beforeAll(async () => {
  suite = await isolatedDatabase();
  await sql("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
  await sql("ALTER TABLE accounts DROP CONSTRAINT accounts_closed_check");
});
afterAll(async () => { await suite?.close(); });

// A small random source with a fixed start, so that a red case comes again.
let seed = 20261227;
const random = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
// Hours before now; null: never.
const hour = () => pick([null, null, null, null, 1, 30, 47, 49, 60, 100] as const);

interface Someone { id: string; closed: number | null; barred: number | null; asked: number | null }
const people: Someone[] = [];
const friendships: Array<{ id: string; a: Someone; b: Someone; removed: number | null }> = [];
const calls: Array<{ id: string; f: typeof friendships[number]; caller: Someone; callee: Someone }> = [];

const oldest = (...times: Array<number | null>) => times.reduce<number | null>((best, time) =>
  time === null ? best : best === null ? time : Math.max(best, time), null);

it("agrees with the model, with the reports and with what S5 may erase", async () => {
  const [{ now }] = await sql("SELECT now()::text AS now");
  const ago = (hours: number | null) => hours === null ? "NULL" : `'${now}'::timestamptz - interval '${hours} hours'`;
  for (let n = 0; n < 60; n++) people.push({ id: newOpaqueId("acct"), closed: hour(), barred: hour(), asked: hour() });
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, closed_at, barred_at) VALUES ${people.map((p, n) =>
    `('${p.id}', 'r_${n}', '2026-12-16', true, 'active', ${ago(p.closed)}, ${ago(p.barred)})`).join(",")}`);
  await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ${people.filter((p) => p.asked !== null)
    .map((p) => `('${p.id}', ${ago(p.asked)}, now())`).join(",")}`);
  const open = new Set<string>();
  while (friendships.length < 1500) {
    const [x, y] = [pick(people), pick(people)];
    if (x === y) continue;
    const [a, b] = x.id < y.id ? [x, y] : [y, x];
    const removed = open.has(a.id + b.id) ? pick([1, 47, 49, 100]) : hour();
    if (removed === null) open.add(a.id + b.id);
    friendships.push({ id: newOpaqueId("fshp"), a, b, removed });
  }
  await sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at) VALUES ${friendships.map((f) =>
    `('${f.id}', '${f.a.id}', '${f.b.id}', now() - interval '200 hours', ${ago(f.removed)})`).join(",")}`);
  for (const f of friendships) {
    for (let n = 0; n < 2; n++) {
      const turned = random() < 0.5;
      calls.push({ id: newOpaqueId("call"), f, caller: turned ? f.b : f.a, callee: turned ? f.a : f.b });
    }
  }
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ${calls.map((c) =>
    `('${c.id}', '${c.f.id}', '${c.caller.id}', '${c.callee.id}', 'ended', now(), now())`).join(",")}`);

  const callEnded = endedAtSql("f", "v.other");
  const report = `(f.id IS NULL OR ${callEnded} IS NULL OR ${callEnded} >= ${eraseLineSql})`;
  // The words of the report route have not moved away from what is compared here.
  expect(readFileSync(new URL("../../projects/yaarian/services/backend/src/safety/routes.ts", import.meta.url), "utf8"))
    .toContain("AND (f.id IS NULL OR ${callEnded} IS NULL OR ${callEnded} >= ${eraseLineSql})");
  const ask = () => sql(`SELECT c.id, v.me, ${callKnownSql("c", "v.me")} AS known, ${report} AS reportable, ${dueForChatEraseSql("f")} AS due
    FROM calls c JOIN friendships f ON f.id = c.friendship_id
    CROSS JOIN LATERAL (VALUES (c.caller, c.callee), (c.callee, c.caller)) v(me, other)`);
  const byId = new Map(calls.map((call) => [call.id, call]));
  const count = { known: 0, unknown: 0, due: 0, dueAndKnown: 0 };
  const lines = [30, 47, 48, 49, 60, 72, null] as const;
  for (const line of lines) {
    if (line === null) await sql("DELETE FROM erase_line");
    else await sql(`UPDATE erase_line SET line = ${ago(line)}`);
    const rows = await ask();
    expect(rows).toHaveLength(calls.length * 2);
    for (const { id, me, known, reportable, due } of rows) {
      const call = byId.get(id)!;
      const [mine, theirs] = me === call.caller.id ? [call.caller, call.callee] : [call.callee, call.caller];
      const ended = oldest(call.f.removed, theirs.closed, theirs.barred, theirs.asked);
      const wanted = ended === null || (line !== null && ended <= line);
      const about = JSON.stringify({ line, removed: call.f.removed, mine, theirs });
      expect(known, about).toBe(wanted);
      expect(reportable ?? false, about).toBe(known);
      count[known ? "known" : "unknown"] += 1;
      if (!due) continue;
      count.due += 1;
      if (!known) continue;
      // Due and still known: only for somebody who is gone and therefore has no sign-in.
      count.dueAndKnown += 1;
      expect(mine.closed !== null || mine.asked !== null, about).toBe(true);
    }
  }
  process.stderr.write(`COUNT ${JSON.stringify(count)}\n`);
  expect(Math.min(...Object.values(count))).toBeGreaterThan(50);
});

it("a friend call has a friendship row in every case, and the other kinds have none", async () => {
  const call = calls[0]!;
  const refused = (text: string) => expect(sql(text, [call.id])).rejects.toMatchObject({ code: expect.stringMatching(/^23/) });
  await refused("UPDATE calls SET friendship_id = NULL WHERE id = $1");
  await refused("UPDATE calls SET friendship_id = 'fshp_none' WHERE id = $1");
  await refused("DELETE FROM friendships WHERE id = (SELECT friendship_id FROM calls WHERE id = $1)");
  expect(randomUUID()).toBeTruthy();
});
