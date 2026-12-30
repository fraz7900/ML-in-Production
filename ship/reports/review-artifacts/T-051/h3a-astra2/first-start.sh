#!/bin/bash
# The README's start on a real volume, in a clone made with umask 077 (init-role.sql is then 0600, owner uid 1000).
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2 || exit 1
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2
mkdir -p "$S/umask"
cp -r ../../projects/yaarian/infra/server "$S/umask/"
chmod 600 "$S/umask/server/init-role.sql"
test -s "$S/server.env" || exit 1
export YAARIAN_SERVER_ENV="$S/server.env"
dc() { docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" "$@"; }
echo "--- up"; time timeout 22 docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" up -d --wait --pull never 2>&1 | tail -6
echo "--- ps"; dc ps -a --format '{{.Service}} {{.Status}}'
echo "--- postgres log"; dc logs --no-color --no-log-prefix postgres | tail -25
echo "--- backend log"; dc logs --no-color --no-log-prefix backend | tail -5
echo "--- roles and databases"; dc exec -T postgres psql -U postgres -Atc "select rolname from pg_roles where rolname !~ '^pg_'" -c "select datname from pg_database"
