SET search_path = t048_review_opus;
\echo == P1 blocks carried over; handle taken again by the same phone
SELECT replace_account('00000000-0000-4000-8000-00000000000A', 'oldA', 'newA');
SELECT left(blocker, 10) AS blocker, left(target, 10) AS target FROM blocks ORDER BY 1, 2;

\echo == P2 a late first request arrives after the retry already succeeded (two calls, older one last)
SELECT replace_account('00000000-0000-4000-8000-00000000000A', 'second_try', 'try2');
SELECT count(*) AS try2_signins_before FROM sessions WHERE token_hash = 'tok_try2';
SELECT replace_account('00000000-0000-4000-8000-00000000000A', 'first_try', 'try1');
SELECT count(*) AS try2_signins_after FROM sessions WHERE token_hash = 'tok_try2';
SELECT handle, status FROM accounts WHERE handle IN ('second_try', 'first_try') ORDER BY 1;

\echo == P3 rollback: the old server registers a phone that has only a hash (its own INSERT, main auth/routes.ts:53)
INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
  VALUES (acct('bann2'), '00000000-0000-4000-8000-00000000000c', 'bann2', '1.0.0', '2026-12-18', true)
  ON CONFLICT DO NOTHING RETURNING handle AS old_server_registered;
\echo -- the new server comes back: its lookup now has two answers
SELECT handle, status FROM accounts
  WHERE install_hash = h('00000000-0000-4000-8000-00000000000c') OR install_id = '00000000-0000-4000-8000-00000000000c';
\echo -- the README step: run the backfill again
UPDATE accounts SET install_hash = encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex'), install_id = NULL
  WHERE install_id IS NOT NULL;

\echo == P4 the same with a trigger that turns a plain id into its hash
DELETE FROM accounts WHERE handle = 'bann2';
CREATE FUNCTION hash_install() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.install_id IS NOT NULL THEN
    NEW.install_hash := encode(sha256(convert_to(NEW.install_id::text, 'UTF8')), 'hex');
    NEW.install_id := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounts_hash_install BEFORE INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION hash_install();
INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
  VALUES (acct('bann3'), '00000000-0000-4000-8000-00000000000c', 'bann3', '1.0.0', '2026-12-18', true)
  ON CONFLICT DO NOTHING RETURNING handle AS old_server_registered_banned_phone;
INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
  VALUES (acct('fresh'), '00000000-0000-4000-8000-00000000000d', 'fresh', '1.0.0', '2026-12-18', true)
  ON CONFLICT DO NOTHING RETURNING handle AS old_server_registered_new_phone, install_id, left(install_hash, 8) AS hash;

\echo == P5 plan of DELETE FROM sessions WHERE account_id (is there an index?)
SET enable_seqscan = off;
EXPLAIN (COSTS OFF) DELETE FROM sessions WHERE account_id = 'acct_x';
RESET enable_seqscan;
