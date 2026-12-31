#!/usr/bin/env bash
# Usage: ports.sh held <27792|27793>   a held port of the server: port_in_use, then free again
#        ports.sh machine              the disk and memory line; restart of a part
#        ports.sh images               which images the guide's rule lets go
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/h14-review2/lib.sh
alarm_start

part_held() {
  note "port $1 held while the server is stopped: port_in_use, then free again"
  LINES_MAX=1 try server stop backend
  node "$here/hold.mjs" "$1" & holder=$!
  sleep 1
  # Without --wait here: it would only wait for a server that cannot start.
  LINES_MAX=1 try server up -d
  sleep 4
  LINES_MAX=2 try server logs --since 1m backend
  ss -ltnp | grep -E ':(27792|27793) ' | sed 's/^/    ss: /'
  bad_lines
  kill "$holder"
  until_ready 70
}
part_machine() {
  note "the disk and memory line, as printed"
  df -h "$(docker info --format '{{.DockerRootDir}}')"; echo "    df exit $?"
  docker system df; free -m; docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}'
  note "server restart <part>, for Redis and the server (Postgres lies in memory here: a restart would empty it)"
  LINES_MAX=1 try server restart redis
  until_ready 30
  LINES_MAX=1 try server restart backend
  until_ready 40
  states
}
part_images() {
  note "a second version is deployed; status then"
  try version deploy h14-rev2-o-next
  version status 2>&1 | grep -E '^(server|chosen|h14-rev2-o)' | sed 's/^/    /'
  note "the guide's rule: neither runs nor is offered for back, so it may go. First one that was started, then one never started"
  try docker image rm yaarian-backend:h14-rev2-o-head
  try docker image rm yaarian-backend:h14-rev2-o-fresh
  version status 2>&1 | grep -E 'h14-rev2-o|^started image' | sed 's/^/    /'
  docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' "$P" | sed 's/^/    /'
}
"part_$@"
