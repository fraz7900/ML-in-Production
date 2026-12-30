#!/bin/bash
# Repairs the set by hand (role + database), then provokes each kind of database error with its own marker word.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2
export YAARIAN_SERVER_ENV="$S/server.env"
dc() { docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" "$@"; }
sqla() { dc exec -T postgres psql -X -At -U postgres "$@"; }
sql() { dc exec -T -e PGOPTIONS="$OPTS" postgres psql -X -At -U yaarian_server -d yaarian "$@" 2>&1; }
dc exec -T postgres psql -X -q -U postgres -f /docker-entrypoint-initdb.d/init-role.sql
dc up -d --wait --pull never 2>&1 | tail -1
sql <<'SQL' >/dev/null
CREATE SCHEMA IF NOT EXISTS probe;
CREATE TABLE IF NOT EXISTS probe.t (id int PRIMARY KEY, word text UNIQUE, short varchar(3), ref int REFERENCES probe.t, n int CHECK (n < 5));
INSERT INTO probe.t VALUES (1,'mkunique',NULL,NULL,1),(2,'two',NULL,NULL,1) ON CONFLICT DO NOTHING;
SQL
sql <<'SQL' > leaks-client.txt
INSERT INTO probe.t VALUES (3,'mkunique');
INSERT INTO probe.t VALUES (4,'mkcheck',NULL,NULL,9);
INSERT INTO probe.t VALUES (5,'mkforeign',NULL,77);
INSERT INTO probe.t VALUES (NULL,'mknotnull');
INSERT INTO probe.t VALUES (6,'x','mktoolong');
SELECT 'mktypeint'::int;
SELECT 'mktypeuuid'::uuid;
SELECT '{"a": mktypejson}'::jsonb;
SELECT 'mktypedate'::timestamptz;
SELECT * FROM probe.t WHERE mkcolumn = 1;
SELECT 'mksyntax' mksyntaxtoken mkother;
SET statement_timeout = '200ms';
SELECT pg_sleep(2), 'mktimeout';
SET lock_timeout = '100ms';
DO $$ BEGIN RAISE EXCEPTION 'mkraise'; END $$;
COPY probe.t FROM STDIN;
9	mkcopy	x	y
\.
SQL
OPTS= sql -c "BEGIN" -c "UPDATE probe.t SET word='mkdeadA' WHERE id=1" -c "SELECT pg_sleep(1)" -c "UPDATE probe.t SET word='mkdeadA2' WHERE id=2" > dead1.txt &
OPTS= sql -c "BEGIN" -c "UPDATE probe.t SET word='mkdeadB' WHERE id=2" -c "SELECT pg_sleep(1)" -c "UPDATE probe.t SET word='mkdeadB2' WHERE id=1" > dead2.txt &
wait
sql -c "INSERT INTO probe.t SELECT 100, 'mklostclient' FROM pg_sleep(20)" >/dev/null &
sql -c "SELECT pg_sleep(20), 'mkcrash'" >/dev/null &
sleep 1.5
sqla -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE '%mklostclient%' AND pid <> pg_backend_pid()" >/dev/null
P=$(sqla -c "SELECT pid FROM pg_stat_activity WHERE query LIKE '%mkcrash%' AND pid <> pg_backend_pid() LIMIT 1")
echo "killing one database process with -9"; dc exec -T postgres kill -9 "$P"
wait
for i in $(seq 25); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:28531/readyz); [ "$code" = 200 ] && break; sleep 1; done
echo "readyz after the crash: $code after $i s"
curl -s -o /dev/null -w 'bad id %{http_code}\n' http://127.0.0.1:28531/v1/profiles/mkhttppath
curl -s -o /dev/null -w 'bad body %{http_code}\n' -H 'content-type: application/json' -d '{"handle":"mkhttpbody"' http://127.0.0.1:28531/v1/accounts
curl -s -o /dev/null -w 'bad query %{http_code}\n' 'http://127.0.0.1:28531/v1/discovery?cursor=mkhttpquery'
echo "--- told to the client:"; cat leaks-client.txt dead1.txt dead2.txt | grep -oE 'mk[A-Za-z0-9]+' | sort | uniq -c | tr '\n' ' '
echo; echo "--- marker words in the containers' logs:"; dc logs --no-color --no-log-prefix 2>&1 | grep -E 'mk[a-z]'
echo "--- all database log lines since the start of this script"; dc logs --no-color --no-log-prefix postgres | tail -45
echo "--- backend"; dc logs --no-color --no-log-prefix backend | tail -12
