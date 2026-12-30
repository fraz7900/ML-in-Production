#!/usr/bin/env bash
# Run from projects/yaarian under the test lock on an isolated, already started
# server set using the main file. Export YAARIAN_SERVER_ENV and COMPOSE_PROJECT_NAME
# as for that set. Uses only the test login and a throwaway temporary table.
set -eu
: "${COMPOSE_PROJECT_NAME:?set the isolated test project}"
review_compose() {
  docker compose -p "$COMPOSE_PROJECT_NAME" --env-file "${YAARIAN_SERVER_ENV:?}" -f infra/server/docker-compose.yml "$@"
}
answer=$(review_compose exec -T postgres psql -X -At -U yaarian_server -d yaarian 2>&1 <<'SQL'
CREATE TEMP TABLE review_log(id integer primary key, note text);
INSERT INTO review_log VALUES($1,'bad')
\bind 'wrong_type_marker'
\g
SQL
)
grep -q 'invalid input syntax for type integer' <<< "$answer"
sleep 1
logs=$(review_compose logs --no-color)
if grep -F 'wrong_type_marker' <<< "$logs"; then
  echo "FAIL: bound input in container logs"
  exit 1
fi
