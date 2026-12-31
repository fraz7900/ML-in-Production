#!/usr/bin/env bash
# Start, "Before anything", what is well, two people, the staff command with an urgent report. Leaves the set running.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
alarm_start
note "start as the README says"
try server up -d --wait postgres redis
try version deploy h14-rev-o-head
note "erasing, once: off, dry run, all"
try check
try server exec backend node dist/safety/erase/main.js dry-run
sed -i 's/^ERASING=off$/ERASING=all/' "$Y/server.env"
try server up -d --wait
try door up -d
sleep 3
note "Before anything: one look, all well"
every_look
try server ps -a
try door ps -a
note "the guide's exit 127: a shell without the functions"
try bash -c 'server ps -a'
note "people"
try people pair
try people try server
try people try door
note "look.sh stopped from outside: TERM to it; Ctrl-C (INT to its group)"
bash infra/server/look.sh "$Y/look.env" & one=$!
sleep 0.4
kill -TERM "$one"
wait "$one"
echo "    TERM: exit $?"
try timeout -s INT 0.5 bash infra/server/look.sh "$Y/look.env"
try timeout --foreground -s INT 0.5 bash infra/server/look.sh "$Y/look.env"
