-- T-048: the id of the installed app is kept only as a hash. Locks accounts first, then sessions (the last statement).
ALTER TABLE accounts ADD COLUMN install_hash text;
-- The same value as the server's SHA-256 of the lower-case id: the uuid type prints lower case.
UPDATE accounts SET install_hash = encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex')
  WHERE install_id IS NOT NULL;
-- No table rewrite here, or in any migration of a table that snapshot() in db.ts reads: a rewrite (ALTER COLUMN ...
-- TYPE) is not MVCC-safe, so a running server can find no account and answer 401 (F-T-048-31). ANALYZE takes the old
-- ids out of the planner statistics. Their bytes stay in the data files, also after a plain VACUUM (README): the first
-- database with real people is made new, after this file (D-358).
UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;
ANALYZE accounts;
-- A plain id is never stored again, by any statement, also with triggers off.
ALTER TABLE accounts ADD CONSTRAINT accounts_no_install_id CHECK (install_id IS NULL);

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
