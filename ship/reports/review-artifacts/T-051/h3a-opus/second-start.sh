#!/bin/bash
# After first-start.sh: the file is readable now, and the README's start is given again on the same volume.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus
chmod 644 "$S/umask/server/init-role.sql"
export YAARIAN_SERVER_ENV="$S/server.env"
dc() { docker compose -p yaarian-set-rev-o --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" "$@"; }
echo "--- up again"; time timeout 100 docker compose -p yaarian-set-rev-o --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" up -d --wait --pull never 2>&1 | tail -4
echo "--- ps"; dc ps -a --format '{{.Service}} {{.Status}}'
echo "--- backend log"; dc logs --no-color --no-log-prefix backend | tail -4
echo "--- postgres log"; dc logs --no-color --no-log-prefix postgres | tail -4
echo "--- roles and databases"; dc exec -T postgres psql -U postgres -Atc "select rolname from pg_roles where rolname !~ '^pg_'" -c "select datname from pg_database"
