-- T-034 S1: when an account was created. Two statements on purpose: ADD COLUMN with a default would stamp every existing
-- account with the migration time. Existing accounts keep NULL, which means "unknown"; do not backfill. Never sent to a
-- client or logged.
ALTER TABLE accounts ADD COLUMN created_at timestamptz;
ALTER TABLE accounts ALTER COLUMN created_at SET DEFAULT now();
