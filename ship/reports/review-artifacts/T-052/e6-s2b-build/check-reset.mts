import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

const db = await isolatedDatabase();
try {
  const constraints = await db.pool.query(`SELECT conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE conrelid = 'accounts'::regclass ORDER BY conname`);
  console.log(JSON.stringify(constraints.rows, null, 2));
  await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, line_id, closed_at, install_hash,
    age_assurance, receive_calls, practice_requests, call_settings_revision, profile_set)
    VALUES ('closed_reset', 'reset_closed', '2026-12-16', true, 'closed', gen_random_uuid(), now(), NULL, 'verified', true, true, 3, true),
           ('barred_reset', 'reset_barred', '2026-12-16', true, 'suspended', NULL, NULL, 'test-install', 'estimated', true, true, 4, true)`);
  const result = await db.pool.query(`UPDATE accounts SET declared_adult = false, age_assurance = 'declared',
    receive_calls = false, practice_requests = false, call_settings_revision = 1, profile_set = false
    WHERE id IN ('closed_reset', 'barred_reset')
    RETURNING status, declared_adult, age_assurance, receive_calls, practice_requests, call_settings_revision, profile_set`);
  if (result.rowCount !== 2) throw new Error("Expected both reset probes");
  console.log(JSON.stringify(result.rows, null, 2));
} finally { await db.close(); }
