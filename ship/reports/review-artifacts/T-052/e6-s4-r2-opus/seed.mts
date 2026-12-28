// Seeds of the probes: two accounts and as many ended friendships between them as asked for, by SQL alone.
import type { Pool } from "pg";

export const TABLES = ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"];

export async function seedAccounts(pool: Pool): Promise<void> {
  await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
    ('acct_a', 'probe_a', '2026-12-16', true), ('acct_b', 'probe_b', '2026-12-16', true)`);
  await pool.query("UPDATE erase_line SET line = clock_timestamp()");
}

/** Ended 49 hours ago. Its owner and notice rows come from the triggers. */
export async function seedPair(pool: Pool, id: string, kind: "bare" | "writers" | "ops"): Promise<void> {
  await pool.query(`INSERT INTO friendships (id, account_a, account_b, since, removed_at, warmed_up_at, consent_write_stamp_a)
    VALUES ($1, 'acct_a', 'acct_b', clock_timestamp() - interval '60 hours', clock_timestamp() - interval '49 hours',
      clock_timestamp() - interval '55 hours', 1)`, [id]);
  await pool.query("INSERT INTO consents VALUES ($1, 'acct_a'), ($1, 'acct_b')", [id]);
  if (kind === "bare") return;
  await pool.query(`INSERT INTO consent_writers (friendship_id, account_id, writer)
    SELECT $1::text, account, md5($1 || account || g)::uuid FROM unnest(ARRAY['acct_a', 'acct_b']) account, generate_series(1, 2) g`, [id]);
  if (kind === "ops") await pool.query(`INSERT INTO consent_ops (friendship_id, account_id, writer, op)
    SELECT friendship_id, account_id, writer, md5(writer::text)::uuid FROM consent_writers WHERE friendship_id = $1`, [id]);
}

/** Every row of the pair with its transaction id: an equal answer means that nothing was written. */
export async function everything(pool: Pool, id: string): Promise<string> {
  const parts = [];
  for (const table of [...TABLES, "friendships"]) {
    parts.push((await pool.query(`SELECT t.xmin::text, row_to_json(t)::text AS row FROM ${table} t
      WHERE ${table === "friendships" ? "id" : "friendship_id"} = $1 ORDER BY 2`, [id])).rows);
  }
  return JSON.stringify(parts);
}
