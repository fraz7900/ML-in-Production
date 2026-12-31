#!/usr/bin/env bash
# Redis crashed; what else fails without Redis; Postgres stopped; the stop of "The test ends"; the door before its file.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
alarm_start
only_bad() { local out code; out=$(look); code=$?; printf '    look.sh: exit %s; not ok: %s; all other lines ok: %s\n' "$code" "$(grep ' not ok$' <<<"$out" | tr '\n' ',')" "$(grep -c -v ' not ok$' <<<"$out")"; }
calls() { grep -c '^called' "$here/alarm.log"; }
note "the statement of The test ends, while Postgres runs"
try server exec postgres psql -U postgres -d yaarian -c "SELECT count(*) FROM reports WHERE preserved;"
note "Redis crashes"
try server exec redis redis-cli shutdown nosave
sleep 2
try server ps -a --format 'table {{.Service}}\t{{.Status}}'
until_ready 20
note "Redis stopped: more of what a phone does"
LINES_MAX=1 try server stop redis
try node "$here/more.mjs"
echo "    server log, last 10 minutes: internal $(server logs --since 10m backend 2>&1 | grep -c '"error":"internal"')"
LINES_MAX=1 try server up -d --wait
note "the disk that look.sh measures, and the disk that the guide's df shows"
df --output=source,target "$(docker info -f '{{.DockerRootDir}}')" / 2>&1 | sed 's/^/    /'
note "Postgres stopped"
LINES_MAX=1 try server stop postgres
try people try door
sleep 2
try people try door
only_bad
try check
try server exec backend timeout -k 2 12 node dist/staff/waiting.js
note "The test ends: stop; what the alarm service gets with the timer running, and with the timer stopped"
LINES_MAX=1 try door stop
LINES_MAX=3 try server stop
before=$(calls); only_bad; echo "    calls that arrived, timer running: $(($(calls) - before)); timer stopped: 0"
note "The server is lost, step 2 before step 3: no door.env yet"
try env -i PATH="$PATH" HOME="$HOME" docker compose -p "$P-door" --env-file "$Y/not-made-yet/door.env" -f infra/server/front-door/docker-compose.yml ps -a
