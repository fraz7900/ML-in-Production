#!/bin/bash
# T-048 design review: races on the reviewer's own schema t048_review_opus. Nothing else is touched.
q() { docker exec yaarian-postgres-1 psql -U yaarian -d yaarian_t009_test -q -A -t -c "SET search_path = t048_review_opus" -c "$1" 2>&1; }
U=00000000-0000-4000-8000-0000000000
q "SELECT seed('r1o','${U}11'), seed('r1x','${U}12'), seed('r2o','${U}13'), seed('r2x','${U}14'), seed('r3a','${U}15'), seed('r3b','${U}16'), seed('r5o','${U}17'), seed('r6o','${U}18')" > /dev/null
q "INSERT INTO blocks VALUES (acct('r3a'), acct('r3b'))"
pairs() { q "SELECT left(blocker,8) || ' -> ' || left(target,8) FROM blocks WHERE blocker LIKE 'acct_$1%' OR target LIKE 'acct_$1%' ORDER BY 1"; }

echo "== R1 block first, replacement waits for it"
q "SELECT 'block ' || block_as_main(acct('r1x'), acct('r1o'), 2)" & sleep 0.7
q "SELECT replace_account('${U}11', 'r1n', 'r1n')" & wait; pairs r1

echo "== R2 replacement first, block waits for it (block route as on main, that is S3 without S4)"
q "SELECT replace_account('${U}13', 'r2n', 'r2n', 2)" & sleep 0.7
q "SELECT 'block ' || block_as_main(acct('r2x'), acct('r2o'))" & wait; pairs r2

echo "== R3 both people replaced at the same moment"
q "SELECT replace_account('${U}15', 'r3an', 'r3an', 1)" & q "SELECT replace_account('${U}16', 'r3bn', 'r3bn', 1)" & wait
q "SELECT 'new pair blocked: ' || EXISTS (SELECT 1 FROM blocks WHERE blocker = acct('r3an') AND target = acct('r3bn'))"

echo "== R4 two first registrations of one new phone, different handles"
q "SELECT replace_account('${U}99', 'r4a', 'r4a')" & q "SELECT replace_account('${U}99', 'r4b', 'r4b')" & wait

echo "== R5 two replacements of one phone overlap"
q "SELECT replace_account('${U}17', 'r5a', 'r5a', 1)" & sleep 0.3
q "SELECT replace_account('${U}17', 'r5b', 'r5b')" & wait

echo "== R6 event sender (keys shared, then the session row FOR SHARE) and renewal, against a replacement"
q "BEGIN; SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE id = acct('r6o'); SELECT pg_sleep(1); SELECT 'sender sees sign-in: ' || count(*) FROM (SELECT 1 FROM sessions WHERE token_hash = 'tok_r6o' FOR SHARE) s; SELECT pg_sleep(0.5); COMMIT" & sleep 0.3
q "SELECT replace_account('${U}18', 'r6n', 'r6n')" & sleep 0.2
q "BEGIN; SELECT 1 FROM sessions WHERE token_hash = 'tok_r6o' FOR NO KEY UPDATE; SELECT pg_sleep(1); UPDATE sessions SET expires_at = now() + interval '365 days' WHERE token_hash = 'tok_r6o'; COMMIT" & wait
q "SELECT 'old sign-ins left: ' || count(*) FROM sessions WHERE token_hash = 'tok_r6o'"
