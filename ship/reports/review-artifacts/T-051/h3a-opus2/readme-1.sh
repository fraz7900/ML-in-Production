#!/bin/bash
# README, "Start", then "When something is wrong", on a first start whose init script cannot be read (F-T-051-832).
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/fresh/projects/yaarian || exit 1
install -m 600 infra/server/server.env.example /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/server.env
python3 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/fill.py /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/server.env
source /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/server-fn.sh
# Shell values that must not steer the set.
export YAARIAN_PG_PORT=5432 YAARIAN_DB_PASSWORD=fromtheshell COMPOSE_PROJECT_NAME=yaarian DATABASE_URL=postgresql://x@127.0.0.1:5432/other
chmod 600 infra/server/init-role.sql
echo "=== server up -d --wait"; time server up -d --wait --pull never; echo "exit $?"
echo "=== server ps"; server ps -a --format '{{.Service}} {{.Status}}'
echo "=== server logs postgres backend"; server logs postgres backend | tail -25
echo "=== README: chmod 644, init-role.sql by hand, up"
chmod 644 infra/server/init-role.sql
server exec postgres psql -U postgres -f /docker-entrypoint-initdb.d/init-role.sql; echo "exit $?"
time server up -d --wait --pull never; echo "exit $?"
server ps -a --format '{{.Service}} {{.Status}}'
curl -s -o /dev/null -w 'readyz %{http_code}\n' http://127.0.0.1:13000/readyz
echo "=== erase check"; server exec backend node dist/safety/erase/main.js check; echo "exit $?"
