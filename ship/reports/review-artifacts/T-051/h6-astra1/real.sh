#!/usr/bin/env bash
# A new version of the server, back, and status (T-051 H6). See README.md here. Usage:
#   yaarian.sh <settings file> deploy <tag> | back | status        exit 0 done, 1 not done, 2 wrong use
#
# Four image tags of the project are all it remembers. What Docker runs is always asked, never noted.
# tag        which version                                     moved
# :live      the chosen one, which `server up -d` starts       just before a start
# :ready     the last one that became ready                    when a start is ready; `deploy` takes a ready server
#                                                              that was put in service by hand
# :previous  what `back` starts                                `deploy`: before the stop, takes :ready.
#                                                              `back`: when its version is ready, takes the old :ready
# :pending   a `deploy` or `back` is under way or was cut off  set before the stop, removed when handled to its end
set -euo pipefail
project=yaarian-set-rev6-a
ready_seconds=60
max_restarts=3

usage() { echo "usage: yaarian.sh <settings file> deploy <tag> | back | status" >&2; exit 2; }
say() { printf '%s\n' "$*"; }
# Fixed words first, so that a fault can be searched for. Nothing that Docker prints is ever passed on.
fail() { printf 'fault: %s\n' "$*" >&2; exit 1; }
trap 'say "cut off: ask status, then run the same command again" >&2; exit 1' INT TERM HUP

[[ $# -ge 2 && -f $1 && -r $1 ]] || usage
case "$2:$#" in
  deploy:3) [[ $3 =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || usage ;;
  back:2 | status:2) ;;
  *) usage ;;
esac
file=$(realpath -- "$1")
dir=$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")
(( (8#$(stat -c %a -- "$file") & 8#044) == 0 )) || fail "settings_file_readable_by_others: chmod 600 it"

# Every call of Docker: with a time limit, and with nothing of the caller's shell.
limit=30
dk() {
  timeout --foreground -k 5 "$limit" env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV="$file" docker "$@" 2>/dev/null
}
compose() { dk compose -p "$project" --env-file "$file" -f "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/infra/server/docker-compose.yml" -f "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/infra/server/docker-compose.try.yml" "$@"; }

id_of() { dk image ls -q --no-trunc "$1" || fail "docker_does_not_answer"; }
tag() { dk tag "$1" "$project:$2" >/dev/null || fail "tag_not_set: $2"; }
untag() {
  local found
  found=$(id_of "$project:$1")
  [[ -z $found ]] || dk rmi "$project:$1" >/dev/null || fail "tag_not_removed: $1"
}
read_tags() {
  live=$(id_of "$project:live")
  ready=$(id_of "$project:ready")
  previous=$(id_of "$project:previous")
  pending=$(id_of "$project:pending")
}

# An image as a person knows it: its yaarian-backend tag and its commit.
name() {
  local info tags commit one shown=${1:7:12}
  info=$(dk image inspect "$1" --format '{{join .RepoTags " "}}|{{index .Config.Labels "org.opencontainers.image.revision"}}') || info="|"
  IFS='|' read -r tags commit <<<"$info"
  for one in $tags; do
    if [[ $one == yaarian-backend:* ]]; then shown=${one#*:}; break; fi
  done
  say "$shown (commit ${commit:0:12})"
}

# The server's container, as Docker has it now.
look() {
  local id out
  c_image="" c_state=none c_health=none c_restarts=0 c_since=""
  id=$(compose ps -a -q backend) || fail "docker_does_not_answer"
  [[ -n $id ]] || return 0
  out=$(dk inspect "$id" --format '{{.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}} {{.State.StartedAt}}') ||
    fail "docker_does_not_answer"
  read -r c_image c_state c_health c_restarts c_since <<<"$out"
}
serving() { [[ $c_state == running && $c_health == healthy ]]; }

health_of() {
  local id
  id=$(compose ps -a -q "$1") || return 1
  [[ -n $id && $(dk inspect "$id" --format '{{.State.Health.Status}}') == healthy ]]
}
settings_say_live() { [[ $'\n'$(compose config --images)$'\n' == *$'\n'"$project:live"$'\n'* ]]; }
check_set() {
  settings_say_live || fail "settings_image_not_live: the settings file must say YAARIAN_BACKEND_IMAGE=$project:live"
  local service
  for service in postgres redis; do
    health_of "$service" || fail "${service}_not_healthy: see \`server logs $service\`"
  done
}

# `db`: the names of the migrations that the database has.
psql_one() { compose exec -T postgres psql -X -A -t -U yaarian_server -d yaarian -c "$1"; }
ask_database() {
  local has one
  db=""
  has=$(psql_one "SELECT to_regclass('schema_migrations') IS NOT NULL") || return 1
  [[ $has == f ]] && return 0
  [[ $has == t ]] && db=$(psql_one "SELECT filename FROM schema_migrations ORDER BY 1") || return 1
  for one in $db; do [[ $one =~ ^[0-9]{3}_[a-z_]+\.sql$ ]] || return 1; done
}

# Each migration of an image with its first line. The server is not started and gets no settings.
files_of() {
  limit=60 dk run --name "$project-check-$BASHPID" --rm --pull never --network none --read-only --entrypoint sh "$1" -c \
    'cd /app/services/backend/migrations && for f in *.sql; do printf "%s %s\n" "$f" "$(head -n 1 "$f")"; done' ||
    fail "image_not_read"
}
# Prints the first line of migration $2 in the list $1; fails when the list has no such file.
line_of() { awk -v n="$2" '$1 == n { sub(/^[^ ]* ?/, ""); sub(/\r$/, ""); print; found = 1 } END { exit !found }' <<<"$1"; }

# Back to image $1 only if every migration that the database has beyond it says yes. `why` says what does not.
may_go_back() {
  local target one image other found line
  target=$(files_of "$1") || exit 1
  for one in $db; do
    line_of "$target" "$one" >/dev/null && continue
    found=""
    for image in "$c_image" "$live"; do
      [[ -n $image && -z $found ]] || continue
      other=$(files_of "$image") || exit 1
      line=$(line_of "$other" "$one") && found=yes
    done
    [[ -n $found ]] || { why="$one: no image here has this file"; return 1; }
    [[ $line == "-- back: yes" ]] && continue
    [[ $line == "-- back:"* ]] || line="it has no \`-- back:\` line"
    why="$one: ${line:0:200}"
    return 1
  done
}

stop_server() {
  limit=90 compose stop backend >/dev/null || return 1
  look
  [[ $c_state == @(none|exited|created|dead) ]]
}
# Starts image $1 as :live and waits until it is ready.
start() {
  local end i
  tag "$1" live
  live=$1
  say "starting $(name "$1")"
  limit=60 compose up -d --no-deps --force-recreate --pull never backend >/dev/null || return 1
  say "waiting until it is ready, at most $ready_seconds s"
  end=$((SECONDS + ready_seconds))
  for ((i = 0; i < ready_seconds && SECONDS < end; i++)); do
    look
    [[ $c_image == "$1" ]] && serving && return 0
    ((c_restarts < max_restarts)) || return 1
    sleep 1
  done
  return 1
}

# The version $1 is in service. After `back`, the one that was in service before it becomes :previous.
in_service() {
  tag "$1" ready
  [[ $command != back || -z $ready || $ready == "$1" ]] || tag "$ready" previous
  untag pending
}

replace() { # Stops what runs and starts image $1.
  tag "$1" pending
  say "stopping the server (at most 60 s)"
  if ! stop_server; then
    untag pending
    fail "old_server_not_stopped: nothing new was started; see \`server logs backend\`"
  fi
  start "$1"
}

deploy() {
  local target commit files one
  target=$(id_of "yaarian-backend:$1")
  [[ -n $target ]] || fail "image_missing: yaarian-backend:$1 is not on this machine"
  commit=$(dk image inspect "$target" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') || fail "docker_does_not_answer"
  [[ $commit =~ ^[0-9a-f]{7,40}$ ]] || fail "image_without_commit: yaarian-backend:$1"
  say "image $(name "$target") is here"
  check_set
  ask_database || fail "database_not_asked: nothing was changed; see \`server logs postgres\`"
  files=$(files_of "$target") || exit 1
  for one in $db; do
    line_of "$files" "$one" >/dev/null ||
      fail "migration_missing_in_image: the database has $one and this image does not. Use \`back\`, or see README.md"
  done
  say "the image has every migration of the database"
  look
  read_tags
  # What a person put in service by hand was last in service.
  if [[ -z $pending && $c_image != "$ready" ]] && serving; then
    tag "$c_image" ready
    ready=$c_image
  fi
  if [[ $c_image == "$target" ]] && serving; then
    tag "$target" live
    in_service "$target"
    say "$(name "$target") is running and ready already"
    return 0
  fi
  [[ -z $ready || $ready == "$target" ]] || tag "$ready" previous
  if replace "$target"; then
    in_service "$target"
    say "ready: $(name "$target")"
    return 0
  fi
  say "it did not become ready; see \`server logs backend\`"
  stop_server || fail "failed_server_not_stopped: it may still be starting again; see \`server logs backend\`"
  previous=$(id_of "$project:previous")
  if [[ -z $previous || $previous == "$target" ]]; then
    say "there is no version before to go back to"
  elif ! ask_database; then
    say "no way back: the database could not be asked"
  elif ! may_go_back "$previous"; then
    say "no way back past $why"
  elif say "going back" && start "$previous"; then
    in_service "$previous"
    say "not deployed. Back in service: $(name "$previous")"
    return 1
  else
    stop_server || fail "failed_server_not_stopped: see \`server logs backend\`"
    untag pending
    say "neither became ready. Left stopped; \`server up -d\` would start $(name "$previous"); see README.md, \"When something is wrong\""
    return 1
  fi
  untag pending
  say "left stopped. \`server up -d\` would start this failed version again; see README.md, \"When something is wrong\""
  return 1
}

back() {
  check_set
  read_tags
  [[ -n $previous ]] || fail "nothing_to_go_back_to: there is no version before"
  look
  # Cut off after :ready had moved: that command was done but for its mark.
  if [[ -n $pending && $pending == "$ready" && $c_image == "$ready" && $live == "$ready" ]] && serving; then
    untag pending
    say "$(name "$ready") is running and ready already"
    return 0
  fi
  if [[ $c_image == "$previous" && $live == "$previous" ]] && serving; then
    if [[ $ready == "$previous" ]]; then
      untag pending
      fail "nothing_to_go_back_to: $(name "$previous") is running already"
    fi
    in_service "$previous"
    say "$(name "$previous") is running and ready already"
    return 0
  fi
  ask_database || fail "database_not_asked: nothing was changed; see \`server logs postgres\`"
  may_go_back "$previous" || fail "back_refused: $why. Nothing was changed; README.md says how to do it by hand"
  say "going back to $(name "$previous")"
  if replace "$previous"; then
    in_service "$previous"
    say "ready: $(name "$previous")"
    return 0
  fi
  stop_server || fail "failed_server_not_stopped: see \`server logs backend\`"
  untag pending
  say "it did not become ready; see \`server logs backend\`"
  say "left stopped. \`back\` tries it again and \`deploy <tag>\` starts the other one; \`server up -d\` would start this failed one"
  return 1
}

status() {
  local service answers=no good=no
  look
  read_tags
  if [[ $busy == yes ]]; then
    say "a deploy or back is running now"
  elif [[ -n $pending ]]; then
    say "a deploy or back was cut off on the way to $(name "$pending"): run it again"
  fi
  case $c_state in
    running)
      compose exec -T backend node -e \
        "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" &&
        answers=yes
      [[ $c_health == healthy ]] && good=yes
      say "server: $(name "$c_image"), since $c_since, restarts $c_restarts, healthy $good, ready $answers"
      ;;
    restarting) say "server: $(name "$c_image") fails and starts again, restarts $c_restarts" ;;
    *) say "server: not running" ;;
  esac
  for service in postgres redis; do
    if health_of "$service"; then say "$service: healthy"; else say "$service: not healthy"; fi
  done
  [[ -z $live ]] || say "chosen: $(name "$live")"
  [[ -z $live || -z $c_image || $c_image == "$live" ]] || say "changed by hand: what runs is not the chosen version"
  if [[ -z $pending && $busy == no && -n $live && $live != "$ready" ]] && ! { [[ $c_image == "$live" ]] && serving; }; then
    say "the chosen version failed: \`server up -d\` would start it again"
  fi
  if [[ -z $previous ]] || { [[ $previous == "$ready" && $c_image == "$previous" && $live == "$previous" ]] && serving; }; then
    say "back would start: nothing"
  else
    say "back would start: $(name "$previous")"
  fi
  settings_say_live || say "the settings file does not say YAARIAN_BACKEND_IMAGE=$project:live"
}

# The lock is on the settings file itself and ends with the process. `status` only asks for it.
command=$2
busy=no
exec 9<"$file"
dk version >/dev/null || fail "docker_does_not_answer"
case $command in
  status)
    if flock -n -s 9; then flock -u 9; else busy=yes; fi
    status
    ;;
  *)
    flock -n 9 || fail "another_is_running: a deploy or back is under way"
    if [[ $command == deploy ]]; then deploy "$3"; else back; fi
    ;;
esac
