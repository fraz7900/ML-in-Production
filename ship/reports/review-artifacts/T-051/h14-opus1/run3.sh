#!/usr/bin/env bash
# "Close the door at once" and its smaller steps; the server and Redis stopped and crashed.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
alarm_start
only_bad() { local out code; out=$(look); code=$?; printf '    look.sh: exit %s; not ok: %s; all other lines ok: %s\n' "$code" "$(grep ' not ok$' <<<"$out" | tr '\n' ',')" "$(grep -c -v ' not ok$' <<<"$out")"; }
note "the door is closed, and opened again"
LINES_MAX=1 try door stop
try door ps -a --format 'table {{.Service}}\t{{.Status}}'
try people try door
try people try server
only_bad
LINES_MAX=1 try door up -d
sleep 2
try people try door
note "no new people: the guide's statement, then the spare code"
try server exec postgres psql -U postgres -d yaarian -c "UPDATE invitations SET expires_at = now() WHERE expires_at > now();"
try people spare
note "the server stopped; what a phone gets; the guide's Do"
LINES_MAX=1 try server stop backend
try people try door
only_bad
try check
LINES_MAX=1 try server up -d --wait
only_bad
note "the server's process killed from outside Docker (a crash)"
kill -9 "$(docker inspect -f '{{.State.Pid}}' "$P-backend-1")" && until_ready 40
sleep 6
only_bad
note "Redis stopped"
LINES_MAX=1 try server stop redis
sleep 2
try people try door
only_bad
LINES_MAX=1 try server up -d --wait
until_ready 30
try people try door
only_bad
