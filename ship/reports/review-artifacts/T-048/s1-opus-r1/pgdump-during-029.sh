#!/usr/bin/env bash
# A pg_dump that starts while 029 holds its lock: how many accounts are in the dump?
# Usage: pgdump-during-029.sh <migrations folder>. Uses its own schema r48d_probe in the test database and drops it.
set -euo pipefail
M="$1"
psql_() { docker exec -i yaarian-postgres-1 psql -q -v ON_ERROR_STOP=1 -U yaarian -d yaarian_t009_test "$@"; }
psql_ -c "CREATE SCHEMA r48d_probe"
{ echo "SET search_path = r48d_probe;"; for f in "$M"/0[01]*.sql "$M"/02[0-5]*.sql; do echo "BEGIN;"; cat "$f"; echo; echo "COMMIT;"; done
  echo "INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult) SELECT 'acct_d' || n, gen_random_uuid(), 'd_' || n, '2026-12-16', true FROM generate_series(1,50) n;"
  echo "INSERT INTO sessions SELECT 'tok' || id, id, now() + interval '9 days' FROM accounts;"; } | psql_ -f - > /dev/null
{ echo "SET search_path = r48d_probe; BEGIN;"; cat "$M/029_account_lines.sql"; echo; echo "SELECT pg_sleep(5); COMMIT;"; } | psql_ -f - > /dev/null &
sleep 1.5
docker exec yaarian-postgres-1 pg_dump -U yaarian -d yaarian_t009_test -n r48d_probe --data-only -t r48d_probe.accounts -t r48d_probe.sessions \
  | awk '/^COPY/ {t=$2; next} /^\\\.$/ {t=""} t {n[t]++} END {print "in the dump: accounts", n["r48d_probe.accounts"]+0, "sessions", n["r48d_probe.sessions"]+0}'
echo "pg_dump exit codes: ${PIPESTATUS[*]}"
wait
echo "in the database: accounts $(psql_ -Atc 'SELECT count(*) FROM r48d_probe.accounts')"
psql_ -c "SET client_min_messages = warning; DROP SCHEMA r48d_probe CASCADE"
