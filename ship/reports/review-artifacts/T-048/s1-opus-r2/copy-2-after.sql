\echo == COPY with triggers on
COPY accounts (id, install_id, handle) FROM STDIN;
copied	0a0b0c0d-1111-4222-8333-a48a48a48a48	copied
\.
SELECT id, install_id, install_hash = encode(sha256('0a0b0c0d-1111-4222-8333-a48a48a48a48'), 'hex') AS right_hash FROM accounts;
\echo == COPY with triggers off (pg_restore --disable-triggers)
SET session_replication_role = replica;
COPY accounts (id, install_id, handle) FROM STDIN;
silent	0a0b0c0d-1111-4222-8333-a48a48a48a49	silent
\.
RESET session_replication_role;
SELECT count(*) AS accounts FROM accounts;
DROP SCHEMA r2_copy_probe CASCADE;
