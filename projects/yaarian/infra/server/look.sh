#!/usr/bin/env bash
# One look at the server set (T-051 H9b): see README.md here. A private address is called only while what it stands for
# is well, so a service that misses the call writes to the person. On stdout only fixed names with `ok` or `not ok`:
# never a line of a log, an address or a setting. Exit 0: all is well and all three were called.
# All work stands in functions: the end of this file runs `main` in a fresh shell, and there is no other way to it.
exec 2>/dev/null
set +e -uo pipefail # +e: the caller's SHELLOPTS may hold errexit

bad_settings() { echo "settings not ok"; exit 1; }
no_lock() { echo "lock not ok"; exit 1; }

say() { # name, then the status of what was looked at
  if [ "$2" -eq 0 ]; then echo "$1 ok"; else echo "$1 not ok"; failed=1; fi
  return "$2"
}

# A GET with nothing but the call, through no proxy. The address comes on stdin, so it is on no command line; -q keeps
# ~/.curlrc out. A name or password in the address is refused, and so is one with nothing between `//` and `/`.
status_of() {
  case $1 in *[\"\\]* | *$'\n'*) return 1 ;; http://* | https://*) ;; *) return 1 ;; esac
  local authority=${1#*://}
  authority=${authority%%/*}
  [[ -n $authority && $authority != *@* ]] || return 1
  printf 'url = "%s"\n' "$1" | timeout --foreground -s KILL 5 curl -q -g -s --noproxy '*' --disallow-username-in-url \
    -A '' -o /dev/null -w '%{http_code}' --max-time 4 -K -
}
call() { # name, address, whether what it stands for is well
  local code=""
  [ "$3" -eq 0 ] && code=$(status_of "$2") && [[ $code == 2?? ]] # curl itself ended well, and the code fits
  say "call_$1" $?
}

ready() {
  local code
  [[ $port =~ ^[0-9]+$ ]] && code=$(status_of "http://127.0.0.1:$port/readyz") && [ "$code" = 200 ]
}

containers() { # each running and healthy; none restarted by Docker and started a short while ago
  local service state words status health restarts started since now restarted=0
  local docker_time='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$'
  now=$(date +%s) || now=""
  for service in postgres redis backend; do
    state=$(timeout --foreground -k 1 2 docker inspect -f \
      '{{.State.Status}} {{.State.Health.Status}} {{.RestartCount}} {{.State.StartedAt}}' "$project-$service-1") || state=""
    read -r -d '' -a words <<<"$state"
    [ "${#words[@]}" -eq 4 ] && [[ ${words[3]} =~ $docker_time ]] || words=() # an answer cut short says nothing
    status=${words[0]-} health=${words[1]-} restarts=${words[2]-} started=${words[3]-}
    [ "$status $health" = "running healthy" ]
    say "$service" $?
    if [[ $restarts =~ ^[0-9]+$ ]] && since=$(date -d "$started" +%s) && [[ "$since $now" =~ ^-?[0-9]+\ [0-9]+$ ]]; then
      [ "$restarts" != 0 ] && ((now - since < restart_quiet_seconds)) && restarted=1
    else
      restarted=1
    fi
  done
  say restarts "$restarted"
}

disk() {
  local root percent two_lines=$'^[^\n]*\n *([0-9]{1,3})%$' # the heading, then one number
  root=$(timeout --foreground -k 1 2 docker info -f '{{.DockerRootDir}}') && [[ $root == /* ]] || return 1
  percent=$(timeout --foreground -k 1 2 df --output=pcent -- "$root") || return 1
  [[ $percent =~ $two_lines ]] && ((10#${BASH_REMATCH[1]} < disk_limit_percent))
}

memory() {
  local available
  available=$(timeout --foreground -k 1 2 free -m | awk '$1 == "Mem:" { print $7 }') || return 1
  [[ $available =~ ^[0-9]+$ && $min_memory_mb =~ ^[0-9]{1,6}$ ]] && ((10#$available > 10#$min_memory_mb))
}

log() { # the server's last ten minutes, each word only as the server says it; the lines go into awk and nowhere else
  timeout --foreground -k 1 5 docker logs --since 10m "$backend" 2>&1 | awk -v allowed="$internal_lines_allowed" '
    /^(startup_failed|port_in_use)$/ || /"error":"(startup_failed|port_in_use|room_cleanup_stuck|call_must_end_failed|talk_insert_met_row)"/ { bad = 1 }
    /"error":"internal"/ { internal++ }
    END { exit (bad || internal > allowed) }'
}

# The two commands of the server run inside its container and its memory limit, so one after the other. The inner
# `timeout` ends the process there; the outer one only the `docker exec` that waits for it.
urgent() { # believed only with exit 0 and the whole line, byte by byte; a report about the reader counts as waiting too
  timeout --foreground -k 1 15 docker exec "$backend" timeout -k 2 12 node dist/staff/waiting.js |
    cmp -s - <(printf '%s\n' "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok")
}

erasing() {
  local lines
  lines=$(timeout --foreground -k 1 13 docker exec "$backend" timeout -k 2 10 node dist/safety/erase/main.js check) &&
    [ "${lines##*$'\n'}" = "result=ok" ] && [[ ${lines%%$'\n'*} == *" waiting_for_clock=false "* ]] # F-T-051-1355
}

# Two parts side by side. At their longest, in seconds: the first 5+9+6+3+6+5 = 34, the second 16+5+14+5 = 40, under 42.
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

main() { # the settings file
  exec 2>/dev/null
  set -uo pipefail
  export LC_ALL=C
  # The settings, from a file that only its owner can read, line by line and never run. None is exported. It is opened
  # once, so that what is asked about is what is read, and held: a second look ends before it reads a line.
  [ -f "$1" ] && [ -r "$1" ] && exec 8<"$1" && [ -f /proc/self/fd/8 ] &&
    [[ $(stat -L -c '%s %a' /proc/self/fd/8) =~ ^[0-9]{1,4}\ [0-7]*00$ ]] || bad_settings
  flock -n 8 || no_lock
  well_url="" urgent_url="" erasing_url="" project=yaarian-server port=3000
  min_memory_mb=256 # an estimate: half the server's own limit
  while IFS= read -r line || [ -n "$line" ]; do
    value=${line#*=}
    case $line in
      "" | "#"*) ;;
      YAARIAN_LOOK_WELL_URL=*) well_url=$value ;;
      YAARIAN_LOOK_URGENT_URL=*) urgent_url=$value ;;
      YAARIAN_LOOK_ERASING_URL=*) erasing_url=$value ;;
      YAARIAN_LOOK_PROJECT=*) project=$value ;;
      YAARIAN_LOOK_PORT=*) port=$value ;;
      YAARIAN_LOOK_MIN_MEMORY_MB=*) min_memory_mb=$value ;;
      *) bad_settings ;;
    esac
  done <&8
  [[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]] || bad_settings
  disk_limit_percent=80
  restart_quiet_seconds=600
  internal_lines_allowed=3
  backend="$project-backend-1"

  # The set's own lock, in a fixed place, so that it holds whatever file or copy of this script was started. Opened for
  # reading, so that one made by another user serves too; made when it is missing and never removed.
  local lock="/run/lock/$project-look.lock"
  [ -e "$lock" ] || : >>"$lock"
  [ -f "$lock" ] && exec 9<"$lock" && flock -n 9 || no_lock

  failed=0
  server_part &
  server_job=$!
  well_part
  well_status=$?
  wait "$server_job" && [ "$well_status" -eq 0 ]
}

(($# == 1)) || bad_settings
# `main` runs with nothing of the caller's shell (no proxy, no function, no name that means something here), in a process
# group of its own that `timeout` heads. This shell stays: when the job has ended, at its limit or on a TERM, it kills
# whatever of the group is left, so a helper that ignores TERM does not stay behind with the lock.
keep=("PATH=$PATH" "HOME=${HOME-}")
for name in ${!DOCKER_@}; do keep+=("$name=${!name}"); done
job="" term=""
trap 'term=1; [ -z "$job" ] || kill -TERM "$job"' TERM
env -i "${keep[@]}" timeout -k 1 42 bash -c \
  "$(declare -f bad_settings no_lock say status_of call ready containers disk memory log urgent erasing well_part server_part main)
main \"\$1\"" look.sh "$1" &
job=$!
[ -z "$term" ] || kill -TERM "$job"
wait "$job"
status=$?
if [ -n "$term" ]; then wait "$job"; status=$?; fi # the TERM ended the first wait early
kill -KILL -- "-$job"
exit "$status"
