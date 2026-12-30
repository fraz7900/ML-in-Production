#!/usr/bin/env bash
# One look at the server set (T-051 H9b): see README.md here. A private address is called only while what it stands for
# is well, so a service that misses the call writes to the person. On stdout only fixed names with `ok` or `not ok`:
# never a line of a log, an address or a setting. Exit 0: all is well and all three were called.
exec 2>/dev/null
set -uo pipefail
export LC_ALL=C

# The settings, all from the environment. The addresses are kept from the commands this script starts.
well_url=${YAARIAN_LOOK_WELL_URL:-} urgent_url=${YAARIAN_LOOK_URGENT_URL:-} erasing_url=${YAARIAN_LOOK_ERASING_URL:-}
unset YAARIAN_LOOK_WELL_URL YAARIAN_LOOK_URGENT_URL YAARIAN_LOOK_ERASING_URL
project=${YAARIAN_LOOK_PROJECT:-yaarian-server}
port=${YAARIAN_LOOK_PORT:-3000}
min_memory_mb=${YAARIAN_LOOK_MIN_MEMORY_MB:-256} # an estimate: half the server's own limit
disk_limit_percent=80
restart_quiet_seconds=600
internal_lines_allowed=3
backend="$project-backend-1"

# A second look started meanwhile ends here. The lock is on this file itself, so there is none to make or to clear.
exec 9<"$0"
if ! flock -n 9; then echo "lock not ok"; exit 1; fi

failed=0
say() { # name, then the status of what was looked at
  if [ "$2" -eq 0 ]; then echo "$1 ok"; else echo "$1 not ok"; failed=1; fi
  return "$2"
}

# A GET with nothing but the call. The address comes on stdin, so it is on no command line; -q keeps ~/.curlrc out.
status_of() {
  case $1 in *[\"\\]* | *$'\n'*) return 1 ;; http://* | https://*) ;; *) return 1 ;; esac
  printf 'url = "%s"\n' "$1" | curl -L -q -g -s -A '' -o /dev/null -w '%{http_code}' --max-time 4 -K -
}
call() { # name, address, whether what it stands for is well
  local code=""
  [ "$3" -eq 0 ] && code=$(status_of "$2")
  [[ $code == 2?? ]]
  say "call_$1" $?
}

ready() {
  [[ $port =~ ^[0-9]+$ ]] && [ "$(status_of "http://127.0.0.1:$port/readyz")" = 200 ]
}

containers() { # each running and healthy; none restarted by Docker and started a short while ago
  local service state status health restarts started since now restarted=0
  now=$(date +%s)
  for service in postgres redis backend; do
    state=$(timeout -k 1 2 docker inspect -f \
      '{{.State.Status}} {{.State.Health.Status}} {{.RestartCount}} {{.State.StartedAt}}' "$project-$service-1") || state=""
    read -r status health restarts started <<<"$state"
    [ "$status $health" = "running healthy" ]
    say "$service" $?
    if [[ $restarts =~ ^[0-9]+$ ]] && since=$(date -d "$started" +%s); then
      [ "$restarts" != 0 ] && ((now - since < restart_quiet_seconds)) && restarted=1
    else
      restarted=1
    fi
  done
  say restarts "$restarted"
}

disk() {
  local root percent
  root=$(timeout -k 1 2 docker info -f '{{.DockerRootDir}}') && [[ $root == /* ]] || return 1
  percent=$(timeout -k 1 2 df -P -- "$root" | awk 'NR == 2 { sub(/%$/, "", $5); print $5 }') || return 1
  [[ $percent =~ ^[0-9]+$ ]] && ((10#$percent < disk_limit_percent))
}

memory() {
  local available
  available=$(timeout -k 1 2 free -m | awk '$1 == "Mem:" { print $7 }') || return 1
  [[ $available =~ ^[0-9]+$ && $min_memory_mb =~ ^[0-9]+$ ]] && ((10#$available >= 10#$min_memory_mb))
}

log() { # the server's last ten minutes, each word only as the server says it; the lines go into awk and nowhere else
  timeout -k 1 5 docker logs --since 10m "$backend" 2>&1 | awk -v allowed="$internal_lines_allowed" '
    /^startup_failed$/ || /"error":"(startup_failed|room_cleanup_stuck|call_must_end_failed|talk_insert_met_row)"/ { bad = 1 }
    /"error":"internal"/ { internal++ }
    END { exit (bad || internal > allowed) }'
}

# The two commands of the server run inside its container and its memory limit, so one after the other. The inner
# `timeout` ends the process there; the outer one only the `docker exec` that waits for it.
urgent() { # believed only with exit 0 and the whole line; a report about the reader counts as waiting too
  local line
  line=$(timeout -k 1 15 docker exec "$backend" timeout -k 2 12 node dist/staff/waiting.js) &&
    [ "$line" = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok" ]
}

erasing() {
  local lines
  lines=$(timeout -k 1 13 docker exec "$backend" timeout -k 2 10 node dist/safety/erase/main.js check) &&
    [ "${lines##*$'\n'}" = "result=ok" ]
}

# Two parts side by side, so that the whole look stays within 45 seconds whatever hangs.
well_part() {
  ready
  say ready $?
  containers
  disk
  say disk $?
  memory
  say memory $?
  log
  say log $?
  call well "$well_url" "$failed"
  return "$failed"
}

server_part() {
  urgent
  say urgent $?
  call urgent "$urgent_url" $?
  erasing
  say erasing $?
  call erasing "$erasing_url" $?
  return "$failed"
}

server_part &
server_job=$!
well_part
well_status=$?
wait "$server_job" && [ "$well_status" -eq 0 ]
