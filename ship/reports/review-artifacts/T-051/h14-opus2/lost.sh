#!/usr/bin/env bash
# "The server is lost for good" in the order that is now printed, with a local door; then the start as the README says.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/h14-review2/lib.sh
alarm_start
note "step 2: door.env alone; the two functions stand; neither server.env nor look.env exists"
try node "$here/prepare.mjs" door
ls "$Y" | sed 's/^/    file: /'
try door up -d
sleep 3
try outside
try door ps -a --format 'table {{.Service}}\t{{.Status}}'
note "step 3: the other two files, the start, the deploy"
try node "$here/prepare.mjs" server
LINES_MAX=3 try server up -d --wait postgres redis
try outside
try version deploy h14-rev2-o-head
note "erasing, once"
try check
try dry_run
sed -i 's/^ERASING=off$/ERASING=all/' "$Y/server.env"
LINES_MAX=3 try server up -d --wait
try check
note "Then: /readyz, the door, the look"
try readyz
try outside
try look
states
note "an old sign-in"
curl -s -k --resolve door-rev2-o.test:27795:127.0.0.1 -o /dev/null -w '    %{http_code}\n' -H 'Client-Version: 1.0.0' \
  -H 'Authorization: Bearer made-up-old-sign-in' https://door-rev2-o.test:27795/v1/friendships
