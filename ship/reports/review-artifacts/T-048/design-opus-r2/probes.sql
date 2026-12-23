-- T-048 design revision 2, second check. Runs after the real migrations 001-029, all in ONE transaction that is rolled
-- back (own schema, no advisory key, no NOTIFY leaves the transaction).
CREATE FUNCTION acct(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'acct_' || rpad(n, 24, 'x') $$;
CREATE FUNCTION seed(n text, line uuid DEFAULT NULL, made timestamptz DEFAULT now()) RETURNS void LANGUAGE sql AS $$
  INSERT INTO accounts (id, handle, client_version, terms_version, declared_adult, profile_set, line_id, created_at)
    VALUES (acct(n), n, '1.0.0', '2026-12-18', true, true, line, made);
  INSERT INTO sessions VALUES ('tok_' || n, acct(n), now() + interval '365 days');
$$;
-- main's discovery condition (profiles.ts:71-77), without filters and cursor
CREATE FUNCTION sees(me text) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(handle, ' ' ORDER BY handle) FROM accounts
  WHERE id <> acct(me) AND status = 'active' AND declared_adult AND profile_set
    AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker = acct(me) AND target = accounts.id)
      OR (blocker = accounts.id AND target = acct(me)))
$$;
-- 4.2: X (the row) has blocked a closed account of the viewer's line, and the two are not connected
CREATE FUNCTION line_blocked(s text, x text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM blocks b JOIN accounts c ON c.id = b.target JOIN accounts me ON me.id = acct(s)
    WHERE b.blocker = acct(x) AND c.status = 'closed' AND c.line_id = me.line_id)
$$;
-- 3.4 steps 7 and 9 for an account that has a profile
CREATE FUNCTION replace_as(o text, n text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l uuid;
BEGIN
  DELETE FROM sessions WHERE account_id = acct(o);
  UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
    line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = acct(o) RETURNING line_id INTO l;
  PERFORM seed(n, l);
  INSERT INTO blocks SELECT blocker, acct(n) FROM blocks WHERE target = acct(o);
  INSERT INTO blocks SELECT acct(n), target FROM blocks WHERE blocker = acct(o);
END $$;

\echo == P1 copied blocks: harasser X, his second account Y on another phone, victim V who blocked X, strangers
SELECT seed('v_old'), seed('x'), seed('y'), seed('stranger_a'), seed('stranger_b'), seed('older_blocker');
INSERT INTO blocks VALUES (acct('v_old'), acct('x')), (acct('older_blocker'), acct('x'));
SELECT sees('x') AS x_before, sees('y') AS y_before;
SELECT replace_as('v_old', 'v_new');
SELECT seed('stranger_new');
SELECT sees('x') AS x_after, sees('y') AS y_after;
\echo -- in Y's list, not in X's, after the closing (before it: older_blocker and v_old)
SELECT handle AS singled_out FROM accounts WHERE status = 'active' AND handle = ANY(string_to_array(sees('y'), ' '))
  AND NOT handle = ANY(string_to_array(sees('x'), ' ')) AND handle <> 'x' ORDER BY 1;

\echo == P2 late block, then the closed account is deleted after 30 days (D-350)
SELECT seed('h_old'), seed('w');
SELECT replace_as('h_old', 'h_new');
INSERT INTO blocks VALUES (acct('w'), acct('h_old'));
SELECT line_blocked('h_new', 'w') AS blocked_before_deletion;
SAVEPOINT plain_delete;
\set ON_ERROR_STOP off
DELETE FROM accounts WHERE id = acct('h_old');
ROLLBACK TO SAVEPOINT plain_delete;
\set ON_ERROR_STOP on
DELETE FROM blocks WHERE blocker = acct('h_old') OR target = acct('h_old');
DELETE FROM accounts WHERE id = acct('h_old');
SELECT line_blocked('h_new', 'w') AS blocked_after_deletion;

\echo == P3 S3a without S3b: the reply to a registration was lost, the person tries again with the same handle
INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
  VALUES (acct('lost'), repeat('a', 64), 'my_handle', '1.0.0', '2026-12-18', true);
UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL, line_id = gen_random_uuid()
  WHERE id = acct('lost');
INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
  VALUES (acct('retry'), repeat('a', 64), 'my_handle', '1.0.0', '2026-12-18', true) ON CONFLICT DO NOTHING RETURNING id;

\echo == P4 the pending request of a third person to a closed account: what POST .../actions cancel checks (friends.ts:210-213)
SELECT seed('asker'), seed('t_old');
INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, created_at, expires_at)
  VALUES ('freq_p4', acct('asker'), acct('t_old'), 'hi_connect', now(), now() + interval '14 days');
SELECT replace_as('t_old', 't_new');
SELECT r.status, a.status AS recipient_status, a.status <> 'active' AS cancel_answers_404
  FROM friend_requests r JOIN accounts a ON a.id = r.recipient WHERE r.id = 'freq_p4';
