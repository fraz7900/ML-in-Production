const step = "safety/erase/profile-step.ts";
const ended = "safety/erase/ended.ts";
const replace = "auth/replace.ts";
const sql = "044_profile_erasure.sql";
export const faults = {
  // The clocks.
  noLine: { file: ended, from: "SELECT LEAST(line + interval '48 hours', statement_timestamp())", to: "SELECT LEAST(statement_timestamp())" },
  noClock: { file: ended, from: "SELECT LEAST(line + interval '48 hours', statement_timestamp())", to: "SELECT LEAST(line + interval '48 hours')" },
  later: { file: ended, from: "=> `(LEAST(\n  ${account}.closed_at,", to: "=> `(GREATEST(\n  ${account}.closed_at," },
  onlyClosed: { file: ended, from: "(SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${account}.id)", to: "NULL" },
  early624: { file: ended, from: "- interval '672 hours'", to: "- interval '624 hours'" },
  late720: { file: ended, from: "- interval '672 hours'", to: "- interval '720 hours'" },
  early671: { file: ended, from: "- interval '672 hours'", to: "- interval '671 hours'" },
  // The step.
  noKey: { file: step, from: "if (!await lockAccountForStatus(db, accountId)) return false;", to: "void lockAccountForStatus;" },
  noLockLimit: { file: step, from: "await db.query(`SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`);", to: "void CHAT_ERASE_LOCK_TIMEOUT_MS;" },
  lowered: { file: step, from: "array_position(ARRAY['no', 'answered', 'reached'], a.used), (", to: "1, (" },
  again: { file: step, from: "a.profile_erased_at IS NULL AND", to: "" },
  unusedMark: { file: step, from: "used = (ARRAY['no', 'answered', 'reached'])[GREATEST(\n          array_position(ARRAY['no', 'answered', 'reached'], a.used), (${observedUseRankSql}))],", to: "" },
  bioLeft: { file: step, from: "languages = '{}', bio = '',", to: "languages = '{}'," },
  statusTouched: { file: step, from: "terms_version = NULL, email", to: "status_reason = NULL, terms_version = NULL, email" },
  // The question.
  columnUnread: { file: replace, from: "OR a.used = 'reached' OR (a.used = 'answered' AND a.status <> 'closed')", to: "" },
  answeredClosed: { file: replace, from: "(a.used = 'answered' AND a.status <> 'closed')", to: "a.used = 'answered'" },
  heldCounts: { file: replace, from: "WHERE r.recipient = a.id AND NOT r.held AND r.status = 'declined')", to: "WHERE r.recipient = a.id AND r.status = 'declined')" },
  heldAccepted: { file: replace, from: "WHERE r.recipient = a.id AND NOT r.held AND r.status = 'accepted')", to: "WHERE r.recipient = a.id AND r.status = 'accepted')" },
  declinedClosedRank: { file: replace, from: "WHEN a.status <> 'closed'\n    AND EXISTS", to: "WHEN EXISTS" },
  // The migration.
  checkNoBio: { sql, from: " AND bio = ''", to: "" },
  checkNoQuiet: { sql, from: " AND quiet_hours IS NULL", to: "" },
  checkNoInstall: { sql, from: "install_id IS NULL AND ", to: "" },
  checkNoErased: { sql, from: ",\n  ADD CONSTRAINT accounts_erased_check CHECK (erased_at IS NULL OR profile_erased_at IS NOT NULL);", to: ";" },
  noIndex: { sql, from: "CREATE INDEX accounts_pending_erasure ON accounts (closed_at, id) WHERE erased_at IS NULL;", to: "" },
  // A column that somebody adds later, not in the map; then named in the map as emptied, in neither statement nor check.
  newColumnNoWord: { sql, from: "CREATE INDEX accounts_pending_erasure", to: "ALTER TABLE accounts ADD COLUMN nickname text;\nALTER TABLE accounts ALTER COLUMN nickname SET STATISTICS 0;\nCREATE INDEX accounts_pending_erasure" },
  newColumnForgotten: { also: { file: "safety/erase/map.ts", from: "      [[\"client_version\"], \"emptied\",", to: "      [[\"nickname\"], \"emptied\", \"A name.\", \"off\"],\n      [[\"client_version\"], \"emptied\"," }, sql, from: "CREATE INDEX accounts_pending_erasure", to: "ALTER TABLE accounts ADD COLUMN nickname text;\nALTER TABLE accounts ALTER COLUMN nickname SET STATISTICS 0;\nCREATE INDEX accounts_pending_erasure" },
};
