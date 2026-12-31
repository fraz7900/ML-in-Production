#!/usr/bin/env bash
# Does the script's way to limit a call hold with the real docker? Same words as `dk`, with 3 s instead of 30.
# Usage: bash limits.sh <folder of the set>
set -u
file="$1/server.env"
export YAARIAN_SERVER_ENV="$file"
dk() { timeout --foreground -k 5 3 docker "$@" 2>/dev/null; }
compose() { dk compose -p yaarian-set-rev12-o --env-file "$file" -f "$1/docker-compose.yml" "${@:2}"; }
begin=$SECONDS
out=$(compose "$1" exec -T backend sleep 40)
echo "compose exec that hangs: exit $?, $((SECONDS - begin)) s"
begin=$SECONDS
out=$(compose "$1" exec -T postgres psql -X -q -A -t -U yaarian_server -d yaarian -c "SELECT pg_sleep(20)")
echo "psql that hangs: exit $?, $((SECONDS - begin)) s"
begin=$SECONDS
out=$(dk run --rm --name yaarian-set-rev12-o-run --pull never --network none --read-only --entrypoint sleep yaarian-backend:h6-rev12-o-b 20)
echo "docker run that hangs: exit $?, $((SECONDS - begin)) s"
out=$(compose "$1" exec -T backend node -e "process.exit(3)")
echo "exit code 3 comes through: $?"
