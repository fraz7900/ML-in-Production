\set ON_ERROR_STOP on
SET search_path = t048_review_opus;
ALTER TABLE accounts ALTER COLUMN lock_seq RESTART WITH 2147000001;

CREATE FUNCTION acct(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'acct_' || rpad(n, 24, 'x') $$;
CREATE FUNCTION h(u text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT encode(sha256(convert_to(lower(u), 'UTF8')), 'hex') $$;
CREATE FUNCTION seed(n text, inst uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult, profile_set)
    VALUES (acct(n), inst, n, '1.0.0', '2026-12-18', true, true);
  INSERT INTO sessions VALUES ('tok_' || n, acct(n), now() + interval '30 days');
$$;
SELECT seed('oldA', '00000000-0000-4000-8000-00000000000a');
SELECT seed('exx',  '00000000-0000-4000-8000-00000000000b');
SELECT seed('bann', '00000000-0000-4000-8000-00000000000c');
UPDATE accounts SET status = 'banned' WHERE handle = 'bann';
INSERT INTO blocks VALUES (acct('exx'), acct('oldA'));

\echo == migration as the design words it, on the real tables with rows and foreign keys
BEGIN;
ALTER TABLE accounts ADD COLUMN install_hash text, ADD COLUMN line_id uuid, ADD COLUMN closed_at timestamptz;
UPDATE accounts SET install_hash = encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex'), install_id = NULL
  WHERE install_id IS NOT NULL;
CREATE UNIQUE INDEX accounts_install_hash ON accounts (install_hash) WHERE install_hash IS NOT NULL;
ALTER TABLE accounts DROP CONSTRAINT accounts_status_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_status_check CHECK (status IN ('active','suspended','banned','closed'));
CREATE UNIQUE INDEX accounts_line_living ON accounts (line_id) WHERE status <> 'closed';
ALTER TABLE accounts ADD CONSTRAINT accounts_closed_check CHECK (
  (status = 'closed') = (closed_at IS NOT NULL)
  AND (status <> 'closed' OR (line_id IS NOT NULL AND install_hash IS NULL AND install_id IS NULL)));
COMMIT;
\echo migration applied

-- Section 3.3, steps 1 to 9, as one function. READ COMMITTED: each statement sees what was committed before it.
CREATE FUNCTION replace_account(inst text, wanted text, tok text, pause double precision DEFAULT 0)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE o accounts%ROWTYPE; again accounts%ROWTYPE; n text := acct(tok); line uuid;
BEGIN
  SELECT * INTO o FROM accounts WHERE install_hash = h(inst) OR install_id = inst::uuid;
  IF NOT FOUND THEN
    INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, profile_set)
      VALUES (n, h(inst), wanted, '1.0.0', '2026-12-18', true, true) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN '409 conflict (first registration)'; END IF;
    INSERT INTO sessions VALUES ('tok_' || tok, n, now() + interval '365 days');
    RETURN '201 new';
  END IF;
  PERFORM pg_advisory_xact_lock(0, 0);
  PERFORM pg_advisory_xact_lock(0, o.lock_seq);
  SELECT * INTO again FROM accounts WHERE install_hash = h(inst) OR install_id = inst::uuid;
  IF again.id IS DISTINCT FROM o.id THEN RETURN 'RETRY'; END IF;
  IF again.status IN ('suspended','banned') THEN RETURN '403 suspended'; END IF;
  DELETE FROM sessions WHERE account_id = o.id;
  UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL, install_id = NULL,
    line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = o.id RETURNING line_id INTO line;
  UPDATE accounts SET handle = 'closed.' || id WHERE line_id = line AND status = 'closed' AND lower(handle) = lower(wanted);
  INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, profile_set, line_id)
    VALUES (n, h(inst), wanted, '1.0.0', '2026-12-18', true, true, line);
  INSERT INTO blocks SELECT blocker, n FROM blocks WHERE target = o.id;
  INSERT INTO blocks SELECT n, target FROM blocks WHERE blocker = o.id;
  UPDATE friend_requests SET status = 'cancelled' WHERE sender = o.id AND status = 'pending';
  INSERT INTO sessions VALUES ('tok_' || tok, n, now() + interval '365 days');
  PERFORM pg_sleep(pause);
  RETURN '201 replaced ' || o.handle;
END $$;

-- POST /v1/blocks as on main: lockMembership, checkBlock, INSERT.
CREATE FUNCTION block_as_main(me text, other text, pause double precision DEFAULT 0) RETURNS text LANGUAGE plpgsql AS $$
DECLARE a int; b int;
BEGIN
  SELECT min(lock_seq), max(lock_seq) INTO a, b FROM accounts WHERE id IN (me, other);
  PERFORM pg_advisory_xact_lock_shared(0, a);
  PERFORM pg_advisory_xact_lock_shared(0, b);
  PERFORM pg_advisory_xact_lock(a, b);
  IF (SELECT status FROM accounts WHERE id = me) <> 'active' THEN RETURN '401'; END IF;
  INSERT INTO blocks VALUES (me, other) ON CONFLICT DO NOTHING;
  PERFORM pg_sleep(pause);
  RETURN '204';
END $$;
