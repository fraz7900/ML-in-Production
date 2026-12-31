#!/usr/bin/env bash
# Suspension; the webhook's port held; the file and the database disagree about the password.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
alarm_start
only_bad() { local out code; out=$(look); code=$?; printf '    look.sh: exit %s; not ok: %s; all other lines ok: %s\n' "$code" "$(grep ' not ok$' <<<"$out" | tr '\n' ',')" "$(grep -c -v ' not ok$' <<<"$out")"; }
note "suspend the reported person"
LINES_MAX=14 try people staff "$here/suspend.json"
try people try door
note "the webhook's port held"
LINES_MAX=1 try server stop backend
node "$here/hold.mjs" 27703 & holder=$!
sleep 1
LINES_MAX=1 try server up -d --wait
LINES_MAX=1 try server logs --since 10m backend
kill "$holder"
until_ready 70
note "the file and the database disagree: another password in the database, the server started again"
server exec -T postgres psql -U postgres -c "ALTER ROLE yaarian_server PASSWORD 'other'" </dev/null
LINES_MAX=1 try server restart backend
sleep 4
try server ps -a --format 'table {{.Service}}\t{{.Status}}'
note "the guide's Do, before anything is mended"
LINES_MAX=6 try server logs --since 10m postgres redis backend
echo "    of these: startup_failed $(server logs --since 1m backend 2>&1 | grep -c startup_failed), refused logins $(server logs --since 1m postgres 2>&1 | grep -c 'password authentication failed for user "yaarian_server"')"
LINES_MAX=2 try server up -d --wait
only_bad
note "the hidden prompt, then start"
try node "$here/password.mjs"
LINES_MAX=2 try server up -d --wait
until_ready 70
try server ps -a --format 'table {{.Service}}\t{{.Status}}'
only_bad
