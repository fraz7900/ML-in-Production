// Question 8: 100,000 requests; which index does each statement use?
import { observedUseRankSql } from "../../projects/yaarian/services/backend/src/auth/replace.ts";
import { dueForRequestEraseSql, requestKnownSql } from "../../projects/yaarian/services/backend/src/safety/erase/ended.ts";
import { requestEraseLateSql, requestEraseWorkSql } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { finish, setLine, sql } from "./common.mts";

await setLine(48);
await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
  SELECT 'acct_' || g, 'h_' || g, '2026-12-16', true FROM generate_series(1, 5000) g`);
// Ages from 0 to 60 days since they were made; the young ones partly pending, as in a table nothing was erased from yet.
await sql(`INSERT INTO friend_requests (id, sender, recipient, status, intro_prompt_id, created_at, expires_at)
  SELECT 'freq_' || g, 'acct_' || (1 + g % 5000), 'acct_' || (1 + (g % 5000 + 1 + g / 5000) % 5000),
    CASE WHEN g % 60 < 14 AND g % 7 = 0 THEN 'pending' ELSE (ARRAY['accepted','declined','cancelled','expired'])[1 + g % 4] END,
    'new_here', t, t + interval '14 days'
  FROM generate_series(1, 100000) g, LATERAL (SELECT now() - (g % 60) * interval '1 day' - g * interval '1 millisecond' AS t) x`);
await sql("ANALYZE friend_requests");
await sql("ANALYZE accounts");
const known = requestKnownSql("r");
const plans: Record<string, string> = {
  step: `SELECT id, sender, recipient, status FROM friend_requests r WHERE ${dueForRequestEraseSql("r")} ORDER BY expires_at, id LIMIT 1`,
  work: `SELECT ${requestEraseWorkSql}`,
  late: `SELECT ${requestEraseLateSql}`,
  sweepDue: "SELECT id FROM friend_requests WHERE status = 'pending' AND expires_at <= clock_timestamp() ORDER BY id FOR UPDATE SKIP LOCKED",
  list: `SELECT *, clock_timestamp() AS as_of FROM friend_requests r WHERE (sender = 'acct_7' OR (recipient = 'acct_7' AND NOT held)) AND ${known} ORDER BY created_at DESC, id LIMIT 100`,
  mark: `SELECT id FROM accounts a WHERE id = ANY('{acct_7,acct_8}') AND (${observedUseRankSql}) > 1`,
};
for (const [name, text] of Object.entries(plans)) {
  const { rows } = await sql(`EXPLAIN (ANALYZE, BUFFERS) ${text}`);
  const lines = rows.map((row) => String(row["QUERY PLAN"]));
  console.log(name, lines.filter((l) => /Scan|Execution/.test(l)).map((l) => l.trim().replace(/\(cost.*?\) /, "").slice(0, 110)).join("\n   "));
}
await finish([]);
