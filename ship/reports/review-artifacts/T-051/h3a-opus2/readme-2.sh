#!/bin/bash
# The README's repair of an unhealthy Postgres without role and database, step after step as written.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/fresh/projects/yaarian || exit 1
source /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/server-fn.sh
echo "=== before"; server ps -a --format '{{.Service}} {{.Status}}'
server logs postgres backend | tail -4
echo "=== the README's command"
server exec postgres psql -U postgres -f /docker-entrypoint-initdb.d/init-role.sql; echo "exit $?"
echo "=== then server up -d --wait, at once"
time server up -d --wait --pull never; echo "exit $?"
server ps -a --format '{{.Service}} {{.Status}}'
sleep 8
echo "=== the same once more, 8 s later"
time server up -d --wait --pull never; echo "exit $?"
server ps -a --format '{{.Service}} {{.Status}}'
curl -s -o /dev/null -w 'readyz %{http_code}\n' http://127.0.0.1:13000/readyz
echo "=== erase check"; server exec backend node dist/safety/erase/main.js check; echo "exit $?"
echo "=== role done, database missing: the other half of a cut-off start"
server stop backend 2>/dev/null
server exec -T postgres psql -X -q -U postgres -c 'DROP DATABASE yaarian'; echo "drop exit $?"
sleep 6; server logs postgres | tail -2
server exec postgres psql -U postgres -f /docker-entrypoint-initdb.d/init-role.sql; echo "exit $?"
sleep 6
server up -d --wait --pull never 2>&1 | tail -2; echo "exit ${PIPESTATUS[0]}"
curl -s -o /dev/null -w 'readyz %{http_code}\n' http://127.0.0.1:13000/readyz
