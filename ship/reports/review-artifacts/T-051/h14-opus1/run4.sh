#!/usr/bin/env bash
# The staff command as the guide says; then a held port, for each of the server's two ports.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
alarm_start
only_bad() { local out code; out=$(look); code=$?; printf '    look.sh: exit %s; not ok: %s; all other lines ok: %s\n' "$code" "$(grep ' not ok$' <<<"$out" | tr '\n' ',')" "$(grep -c -v ' not ok$' <<<"$out")"; }
waiting() { server exec backend timeout -k 2 12 node dist/staff/waiting.js; }
note "open the report, and leave it open"
LINES_MAX=70 try people staff "$here/open-report.json"
try waiting
only_bad
note "suspend the reported person; the other one is not touched"
LINES_MAX=30 try people staff "$here/suspend.json"
try people try door
note "port $PORT_NAME held by another program while the server is stopped"
LINES_MAX=1 try server stop backend
node "$here/hold.mjs" "$HELD" & holder=$!
sleep 1
LINES_MAX=2 try server up -d --wait
try server ps -a --format 'table {{.Service}}\t{{.Status}}'
LINES_MAX=4 try server logs --since 10m backend
ss -ltnp | grep -E ':(27702|27703) ' | sed 's/^/    ss: /'
only_bad
note "the other program ends; the guide: the server then starts by itself"
kill "$holder"
until_ready 70
try server ps -a --format 'table {{.Service}}\t{{.Status}}'
