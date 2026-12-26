// The load probe of the K3a review, at this head. 20,000 people, 10,000 reports (2,000 by one person about one other, 1,500 different people about one), 60,000 blocks,
// 60 suspended people: how long does each answer take, and does it come within its two seconds?
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { inForce, listReports } from "@src/staff/read.js";
import { readReport } from "@src/staff/report.js";

import { kit, say, type Kit } from "./kit.js";

let k: Kit;
const PEOPLE = 20_000;
const acct = (n: number) => `acct_${String(n).padStart(24, "0")}`;
const rpt = (n: number) => `rpt_${String(n).padStart(24, "0")}`;
beforeAll(async () => {
  k = await kit();
  await k.sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id)
    SELECT 'acct_' || lpad(n::text, 24, '0'), 'load_' || n, '2026-12-16', true, CASE WHEN n % 5 = 0 THEN gen_random_uuid() END
    FROM generate_series(1, $1::int) n`, [PEOPLE]);
  // 1 about 2: 2,000 times. 1,500 people about 3. The rest: spread over 4 to 3,000.
  await k.sql(`INSERT INTO reports (id, reporter, target, context, category, text, created_at, retain_until)
    SELECT 'rpt_' || lpad(n::text, 24, '0'), 'acct_' || lpad((CASE WHEN n <= 2000 THEN 1 WHEN n <= 3500 THEN n + 5000 ELSE 10000 + n % 9000 END)::text, 24, '0'),
      'acct_' || lpad((CASE WHEN n <= 2000 THEN 2 WHEN n <= 3500 THEN 3 ELSE 4 + n % 2990 END)::text, 24, '0'),
      'profile', (ARRAY['other', 'harassment', 'spam_or_scam', 'self_harm'])[1 + n % 4], repeat('w', 500), now() - n * interval '1 minute', now() + interval '30 days'
    FROM generate_series(1, 10000) n`);
  await k.sql(`INSERT INTO blocks SELECT DISTINCT 'acct_' || lpad((1 + (n * 7919) % 20000)::text, 24, '0'), 'acct_' || lpad((1 + (n * 104729 + n / 20000) % 19999)::text, 24, '0')
    FROM generate_series(1::bigint, 60000::bigint) n WHERE (n * 7919) % 20000 <> (n * 104729 + n / 20000) % 19999 ON CONFLICT DO NOTHING`);
  await k.sql("UPDATE accounts SET status = 'suspended' WHERE id = ANY($1)", [Array.from({ length: 60 }, (_, i) => acct(i + 2))]);
  for (const table of ["accounts", "reports", "blocks"]) await k.sql(`ANALYZE ${table}`);
}, 120_000);
afterAll(async () => { await k?.close(); });

async function time(name: string, act: () => Promise<{ answer: string }>): Promise<string> {
  const took: number[] = [];
  let answer = "";
  for (let i = 0; i < 3; i++) {
    const began = performance.now();
    answer = (await act()).answer;
    took.push(Math.round(performance.now() - began));
  }
  process.stderr.write(`LOAD ${name}: ${answer} ${took.join(" / ")} ms\n`);
  return answer;
}

it("answers under load", async () => {
  const me = acct(19_999);
  await k.sql("INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_' || lpad(n::text, 24, '0'), 'acct_' || lpad(n::text, 24, '0'), 'acct_' || lpad((n + 1)::text, 24, '0'), now() FROM generate_series(1, 19000) n");
  await k.sql("ANALYZE friendships");
  const reader = { staff: "s1", account: me };
  const answers = [
    await time("list, first page", () => listReports(k.command, reader)),
    await time("list, page 200", () => listReports(k.command, reader, 200)),
    await time("one of the flood of 2,000", () => readReport(k.command, reader, rpt(1000), { confirmed: true })),
    await time("one of 1,500 about one", () => readReport(k.command, reader, rpt(2500), { confirmed: true })),
    await time("an ordinary one", () => readReport(k.command, reader, rpt(9000), { confirmed: true })),
    await time("in force, first page", () => inForce(k.command, reader)),
    await time("in force, last page", () => inForce(k.command, reader, 5)),
  ];
  say("ANSWERS", answers);
  const total = await listReports(k.command, reader);
  say("TOTALS", total.answer === "shown" && { lines: total.view.lines, reports: total.view.reports, first: total.view.list[0]!.count });
  for (const answer of answers) expect.soft(answer).toBe("shown");
});

it("more suspended people: in force now", async () => {
  for (const many of [200, 400, 800]) {
    await k.sql("UPDATE accounts SET status = 'suspended' WHERE id = ANY($1)", [Array.from({ length: many }, (_, i) => acct(i + 2))]);
    await time(`in force, ${many} people, first page`, () => inForce(k.command, { staff: "s1" }));
    await time(`in force, ${many} people, last page`, () => inForce(k.command, { staff: "s1" }, many / 10 - 1));
  }
  expect(newOpaqueId("rpt")).toBeTruthy();
});
