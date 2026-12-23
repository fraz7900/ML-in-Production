-- COPY of a plain id into the tables of 029. Run: copy-1-before.sql + 029_account_lines.sql + copy-2-after.sql, piped to psql.
-- Own schema, dropped at the end.
CREATE SCHEMA r2_copy_probe;
SET search_path = r2_copy_probe;
CREATE TABLE accounts (id text PRIMARY KEY, install_id uuid UNIQUE, handle text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'active' CONSTRAINT accounts_status_check CHECK (status IN ('active','suspended','banned')));
CREATE TABLE sessions (token_hash text PRIMARY KEY, account_id text NOT NULL REFERENCES accounts(id), expires_at timestamptz);
