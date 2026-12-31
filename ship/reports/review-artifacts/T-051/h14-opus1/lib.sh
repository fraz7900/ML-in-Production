# The guide's commands with my names, ports and paths; sourced by the runs. From projects/yaarian, as the guide says.
# What differs from the guide: project names, the folder for ~/yaarian/, the database and the certificates in memory,
# and `--pull never` at every `up`.
here=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review
cd "$here/../../projects/yaarian" || exit 1
Y=$here/yaarian
P=yaarian-guide-rev-o

server() {
  if [ "$1" = up ]; then shift; set -- up --pull never "$@"; fi
  env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV="$Y/server.env" docker compose -p "$P" --env-file "$Y/server.env" -f "$here/set/docker-compose.yml" "$@"
}
door() {
  if [ "$1" = up ]; then shift; set -- up --pull never "$@"; fi
  env -i PATH="$PATH" HOME="$HOME" docker compose -p "$P-door" --env-file "$Y/door.env" -f infra/server/front-door/docker-compose.yml -f "$here/set/door-memory.yml" "$@"
}
readyz() { curl -s -w ' %{http_code}\n' http://127.0.0.1:27702/readyz; }
look() { bash infra/server/look.sh "$Y/look.env"; }
check() { server exec backend node dist/safety/erase/main.js check; }
version() { bash "$here/set/yaarian.sh" "$Y/server.env" "$@"; }
people() { node "$here/people.mjs" "$@"; }

note() { printf '\n# %s\n' "$*"; }
# Runs what follows, prints it, what it said, its exit number and how long it took. A settings value is never printed.
try() {
  local out code since=$SECONDS
  out=$("$@" 2>&1 </dev/null)
  code=$?
  case $out in *onlyatry*) out="LEAK: a settings value was printed" ;; esac
  printf '$ %s   -> exit %s (%s s)\n' "$*" "$code" "$((SECONDS - since))"
  printf '%s\n' "$out" | grep -v -E '^(first-test[^ ]*|t051-[^ ]*|h14-rev-a[^ ]*): ' | tail -n "${LINES_MAX:-40}" | sed 's/^/    /'
}
every_look() { # "One look at everything"
  try server ps -a --format 'table {{.Service}}\t{{.Status}}'
  try door ps -a --format 'table {{.Service}}\t{{.Status}}'
  try readyz
  try look
  try check
}
alarm_start() {
  node "$here/alarm.mjs" >"$here/alarm.log" 2>&1 &
  alarm=$!
  trap 'kill "$alarm"' EXIT
  sleep 1
}
until_ready() { # at most $1 seconds; says how long it took
  local since=$SECONDS
  while ((SECONDS - since < $1)); do
    case $(readyz) in *" 200") printf '    ready again after %s s\n' "$((SECONDS - since))"; return 0 ;; esac
    sleep 1
  done
  printf '    not ready after %s s\n' "$1"
}
