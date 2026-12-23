-- T-048: the id of the installed app is kept only as a hash. Locks accounts first, then sessions (the last statement).
ALTER TABLE accounts ADD COLUMN install_hash text;
-- The same value as the server's SHA-256 of the lower-case id: the uuid type prints lower case.
UPDATE accounts SET install_hash = encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex')
  WHERE install_id IS NOT NULL;
-- Empties install_id by rewriting the column. An UPDATE to NULL would leave the ids in planner statistics, old row
-- versions and old index entries; the rewrite makes a new table and new indexes and drops the column's statistics.
-- No new lock: ADD COLUMN already holds accounts exclusively. It does not clear the write-ahead log (README).
ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;

-- A rolled-back server still writes install_id: it is hashed before the row is stored or checked for a conflict.
CREATE FUNCTION hash_install_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.install_hash := encode(sha256(convert_to(NEW.install_id::text, 'UTF8')), 'hex');
  NEW.install_id := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hash_install_id BEFORE INSERT ON accounts
  FOR EACH ROW WHEN (NEW.install_id IS NOT NULL) EXECUTE FUNCTION hash_install_id();
-- Partial on purpose: changing a column of a full unique index takes the row lock that stops every referring insert.
CREATE UNIQUE INDEX accounts_install_hash ON accounts (install_hash) WHERE install_hash IS NOT NULL;

-- Accounts made one after the other on one phone form a line, with at most one that is not closed.
ALTER TABLE accounts ADD COLUMN line_id uuid;
CREATE UNIQUE INDEX accounts_living_line ON accounts (line_id) WHERE status <> 'closed';
CREATE INDEX accounts_by_line ON accounts (line_id) WHERE line_id IS NOT NULL;

ALTER TABLE accounts ADD COLUMN closed_at timestamptz;
ALTER TABLE accounts DROP CONSTRAINT accounts_status_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_status_check CHECK (status IN ('active','suspended','banned','closed'));
ALTER TABLE accounts ADD CONSTRAINT accounts_closed_check CHECK (
  (status = 'closed') = (closed_at IS NOT NULL)
  AND (status <> 'closed' OR (line_id IS NOT NULL AND install_hash IS NULL AND install_id IS NULL)));

CREATE INDEX sessions_by_account ON sessions (account_id);
