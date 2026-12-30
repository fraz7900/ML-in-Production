#!/usr/bin/env bash
# A new version of the server, back, and status (T-051 H6). See README.md here. Usage:
#   yaarian.sh <settings file> deploy <tag> | back | status        exit 0 done, 1 not done, 2 wrong use
#
# Image tags of the project are all it remembers. What Docker runs is always asked, never noted.
# tag              which version                             moved
# :live            the chosen one, `server up -d` starts it  just before a start
# :ready           the version last in service               when a version is in service, also one put in by hand
# :previous        the one in service before :ready          in the same step, before :ready moves
# :pending-deploy  `deploy` to it did not finish             set before the stop; away when a version is in service
# :pending-back    `back` to it did not finish               the same; if both are there, :pending-deploy counts
# A version is in service when its container runs, Docker says healthy, it restarted fewer than 3 times and /readyz
# says yes now. A first line `-- back: yes` promises it for every version since the last `no`.

# Once more with only PATH and HOME: no variable or exported function of the caller's shell acts below.
[[ ${1:-} == --clean ]] || exec /usr/bin/env -i PATH="$PATH" HOME="${HOME:-/}" bash -- "${BASH_SOURCE[0]}" --clean "$@"
shift
set -euo pipefail
project=yaarian-set-rev10-a2b
lock_dir=/run/lock
ready_seconds=60
max_restarts=3

usage() { echo "usage: yaarian.sh <settings file> deploy <tag> | back | status" >&2; exit 2; }
say() { printf '%s\n' "$*"; }
# Fixed words first, so that a fault can be searched for. Nothing that Docker prints is ever passed on.
fail() { printf 'fault: %s\n' "$*" >&2; exit 1; }
unanswered() { fail "docker_does_not_answer"; }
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
export YAARIAN_SERVER_ENV="$file"

# Every call of Docker has a time limit.
limit=30
dk() { timeout --foreground -k 5 "$limit" docker "$@" 2>/dev/null; }
compose() { dk compose -p "$project" --env-file "$file" -f "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/infra/server/docker-compose.yml" -f "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/infra/server/docker-compose.try.yml" "$@"; }

id_of() { dk image ls -q --no-trunc "$1" || unanswered; }
tag() { dk tag "$1" "$project:$2" >/dev/null || fail "tag_not_set: $2"; }
untag() {
  local found
  # `set -e` does not act in a function called as a condition, as `change` is.
  found=$(id_of "$project:$1") || exit 1
  [[ -z $found ]] || dk rmi "$project:$1" >/dev/null || fail "tag_not_removed: $1"
}
read_tags() {
  live=$(id_of "$project:live")
  ready=$(id_of "$project:ready")
  previous=$(id_of "$project:previous")
  pending_deploy=$(id_of "$project:pending-deploy")
  pending_back=$(id_of "$project:pending-back")
  [[ -z $pending_deploy ]] || pending_back=""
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

# The server's containers as Docker has them now; more than one is left only by a cut. Fails when Docker does not say.
look() {
  local found id out image state rest
  c_image="" c_state=none c_health=none c_restarts=0 c_since="" containers=() all_images=()
  found=$(compose ps -a -q backend) || return 1
  for id in $found; do
    out=$(dk inspect "$id" --format '{{.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}} {{.State.StartedAt}}') || return 1
    containers+=("$id")
    read -r image state rest <<<"$out"
    all_images+=("$image")
    [[ $c_state == @(running|restarting|paused) ]] && continue
    c_image=$image c_state=$state
    read -r c_health c_restarts c_since <<<"$rest"
  done
}
# /readyz, asked now, as the health check asks it.
answers() {
  compose exec -T backend node -e \
    "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
}
# Is image $1 in service? Leaves what `look` saw.
serves() {
  look || unanswered
  [[ -n $1 && $c_image == "$1" && $c_state == running && $c_health == healthy ]] && ((c_restarts < max_restarts)) && answers
}

health_of() { # 0 healthy, 1 not, 2 not known
  local id health
  id=$(compose ps -a -q "$1") || return 2
  [[ -n $id ]] || return 1
  health=$(dk inspect "$id" --format '{{.State.Health.Status}}') || return 2
  [[ $health == healthy ]]
}
settings_say_live() {
  local images
  images=$(compose config --images) || return 2
  [[ $'\n'$images$'\n' == *$'\n'"$project:live"$'\n'* ]]
}
check_set() {
  local service said=0
  settings_say_live || said=$?
  ((said != 2)) || fail "settings_not_usable: Compose cannot use the settings file; see server.env.example"
  ((said == 0)) || fail "settings_image_not_live: the settings file must say YAARIAN_BACKEND_IMAGE=$project:live"
  for service in postgres redis; do
    said=0
    health_of "$service" || said=$?
    ((said != 2)) || unanswered
    ((said == 0)) || fail "${service}_not_healthy: see \`server logs $service\`"
  done
}

# `db`: the names of the migrations that the database has. With `locked` it first waits, at most 10 s, for the lock that
# the server holds while it applies one (db.ts), so that a statement left behind by a cut-off start is seen.
psql_in_set() {
  local lock=""
  [[ -z $2 ]] || lock="SET lock_timeout = '10s'; SELECT pg_advisory_xact_lock(786195022); "
  compose exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U yaarian_server -d yaarian -c "$lock$1"
}
ask_database() {
  local has one
  db=""
  has=$(psql_in_set "SELECT to_regclass('schema_migrations') IS NOT NULL" "${1:-}") || return 1
  has=${has//$'\n'/}
  [[ $has == f ]] && return 0
  [[ $has == t ]] || return 1
  db=$(psql_in_set "SELECT filename FROM schema_migrations ORDER BY 1" "${1:-}") || return 1
  for one in $db; do [[ $one =~ ^[0-9]{3}_[a-z_]+\.sql$ ]] || return 1; done
}

# `files[image]`: each migration of an image with its sha256 and first line. The server is not started and gets no
# settings. An image does not change, so it is read once.
declare -A files=()
load() {
  [[ -z ${files[$1]+read} ]] || return 0
  files[$1]=$(limit=60 dk run --name "$project-check-$BASHPID" --rm --pull never --network none --read-only --entrypoint sh "$1" -c \
    'cd /app/services/backend/migrations && for f in *.sql; do s=$(sha256sum "$f"); printf "%s %s %s\n" "$f" "${s%% *}" "$(head -n 1 "$f")"; done') ||
    { unset 'files[$1]'; return 1; }
}
# Sets `sum` and `line` of migration $2 in image $1; fails when the image has no such file.
entry() {
  local row
  row=$(awk -v n="$2" '$1 == n { print; exit }' <<<"${files[$1]}")
  [[ -n $row ]] || return 1
  row=${row#* }
  sum=${row%% *} line=${row#* }
  line=${line%$'\r'}
}

# Every image that is kept is asked about a migration: the containers' and each tag's.
kept=()
keep() {
  local image
  for image in "${all_images[@]}" "$live" "$ready" "$previous" "$pending_deploy" "$pending_back"; do
    [[ -z $image || " ${kept[*]} " == *" $image "* ]] || kept+=("$image")
  done
}
# May image $1 be started on this database, as `deploy` or as `back`? Sets `why` to every file that stands in the way.
allowed() {
  local target=$1 one image sum line mine found bad=() missing=() changed=()
  why="image_not_read"
  for image in "$target" "${kept[@]}"; do load "$image" || return 1; done
  for one in $db; do
    mine="" found=""
    if entry "$target" "$one"; then
      mine=$sum
      [[ $2 == deploy ]] || continue
    elif [[ $2 == deploy ]]; then
      missing+=("$one"); continue
    fi
    for image in "${kept[@]}"; do
      entry "$image" "$one" || continue
      found=yes
      if [[ $2 == deploy ]]; then
        [[ $sum == "$mine" ]] || { changed+=("$one"); break; }
      elif [[ $line != "-- back: yes" ]]; then
        [[ $line == "-- back:"* ]] || line="it has no \`-- back:\` line"
        bad+=("$one: ${line:0:200}"); break
      fi
    done
    [[ $2 == deploy || -n $found ]] || bad+=("$one: no image here has this file")
  done
  why=""
  ((${#missing[@]} == 0)) || why="migration_missing_in_image: the database has ${missing[*]} and this image does not"
  ((${#changed[@]} == 0)) || why="${why:+$why; }migration_changed: ${changed[*]} is not the file that another kept image has"
  ((${#bad[@]} == 0)) || why=$(IFS=';'; say "${bad[*]}")
  [[ -z $why ]]
}

# What `back` starts: a `back` that did not finish again, else the version in service before the one that was tried.
choose() {
  choice=$pending_back
  [[ -z $choice ]] || return 0
  local tried=${pending_deploy:-$live}
  if [[ -n $ready && $ready != "$tried" ]]; then choice=$ready; else choice=$previous; fi
  [[ $choice != "$tried" ]] || choice=""
}

# Image $1 is in service: the only place where :previous and :ready move and where a mark goes.
in_service() {
  [[ -z $ready || $ready == "$1" ]] || tag "$ready" previous
  tag "$1" ready
  untag pending-deploy
  untag pending-back
}
# What runs as :live and is ready was last in service, also after a cut or a start by hand.
unsettled() { [[ -n $live && $live != "$ready" ]] && serves "$live"; }

stop_server() {
  limit=90 compose stop backend >/dev/null || return 1
  look || return 1
  [[ $c_state == @(none|exited|created|dead) ]]
}
# Stops what runs, asks the database again and starts image $1; `$2` is the mark's command, empty on the way back of a
# failed deploy, which keeps its mark. `$3` is the rule. Fails when the new one does not come into service.
change() {
  local i end id
  if [[ -n $2 ]]; then
    tag "$1" "pending-$2"
    if [[ $2 == deploy ]]; then untag pending-back; else untag pending-deploy; fi
  fi
  say "stopping the server (at most 60 s)"
  stop_server || fail "old_server_not_stopped: nothing new was started; see \`server logs backend\`"
  ask_database locked || fail "database_not_asked: the server is stopped; see \`server logs postgres\` and run it again"
  allowed "$1" "$3" || fail "${3}_refused: $why. The server is left stopped; see README.md"
  for id in "${containers[@]}"; do
    dk rm "$id" >/dev/null || fail "old_container_not_removed: see \`server ps -a\`"
  done
  tag "$1" live
  live=$1
  say "starting $(name "$1")"
  limit=60 compose up -d --no-deps --force-recreate --pull never backend >/dev/null || return 1
  say "waiting until it is ready, at most $ready_seconds s"
  end=$((SECONDS + ready_seconds))
  for ((i = 0; i < ready_seconds && SECONDS < end; i++)); do
    serves "$1" && return 0
    ((c_restarts < max_restarts)) || return 1
    sleep 1
  done
  return 1
}

# The start of `deploy` and `back`.
prepare() {
  check_set
  ask_database || fail "database_not_asked: nothing was changed; see \`server logs postgres\`"
  look || unanswered
  read_tags
  keep
}
already() {
  [[ $live == "$1" ]] || tag "$1" live
  in_service "$1"
  say "$(name "$1") is running and ready already"
}

deploy() {
  local target commit
  target=$(id_of "yaarian-backend:$1")
  [[ -n $target ]] || fail "image_missing: yaarian-backend:$1 is not on this machine"
  commit=$(dk image inspect "$target" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') || unanswered
  [[ $commit =~ ^[0-9a-f]{7,40}$ ]] || fail "image_without_commit: yaarian-backend:$1"
  say "image $(name "$target") is here"
  prepare
  if unsettled; then in_service "$live"; read_tags; fi
  if serves "$target"; then already "$target"; return 0; fi
  if ! allowed "$target" deploy; then
    local refusal=$why
    choose
    [[ -z $choice ]] || ! allowed "$choice" back || refusal+=". \`back\` starts $(name "$choice")"
    fail "$refusal. Nothing was changed; see README.md"
  fi
  say "the image has every migration of the database"
  if change "$target" deploy deploy; then
    in_service "$target"
    say "ready: $(name "$target")"
    return 0
  fi
  say "it did not become ready; see \`server logs backend\`"
  stop_server || fail "failed_server_not_stopped: it may still be starting again; see \`server logs backend\`"
  read_tags
  keep
  choose
  if [[ -z $choice ]]; then
    say "there is no version before to go back to"
  elif ! ask_database locked; then
    say "no way back: the database could not be asked"
  elif ! allowed "$choice" back; then
    say "no way back past $why"
  elif say "going back" && change "$choice" "" back; then
    in_service "$choice"
    say "not deployed. Back in service: $(name "$choice")"
    return 1
  else
    stop_server || fail "failed_server_not_stopped: see \`server logs backend\`"
    say "neither became ready"
  fi
  say "left stopped. \`server up -d\` would start $(name "$live"); see README.md, \"When something is wrong\""
  return 1
}

back() {
  local was
  prepare
  was=$pending_back
  if unsettled; then in_service "$live"; read_tags; fi
  # A `back` that is run again never turns round.
  if [[ -n $was && $was == "$ready" ]] && serves "$was"; then already "$was"; return 0; fi
  choose
  [[ -n $choice ]] || fail "nothing_to_go_back_to: there is no other version"
  if serves "$choice"; then already "$choice"; return 0; fi
  allowed "$choice" back || fail "back_refused: $why. Nothing was changed; README.md says how to do it by hand"
  say "going back to $(name "$choice")"
  if change "$choice" back back; then
    in_service "$choice"
    say "ready: $(name "$choice")"
    return 0
  fi
  stop_server || fail "failed_server_not_stopped: see \`server logs backend\`"
  say "it did not become ready; see \`server logs backend\`"
  say "left stopped. \`back\` tries it again and \`deploy <tag>\` starts another one; \`server up -d\` would start this failed one"
  return 1
}

# Changes nothing. What could not be asked is `not known`, and then it ends with 1.
status() {
  local service said good=no ready_now=no unknown=0 was
  said=0
  settings_say_live || said=$?
  if ((said == 2)); then say "settings file: Compose cannot use it"; return 1; fi
  read_tags
  if [[ $busy == yes ]]; then
    say "a deploy or back is running now"
  elif [[ -n $pending_deploy ]]; then
    say "the last deploy to $(name "$pending_deploy") did not finish, cut off or failed: run it again; for \`back\` see the last line"
  elif [[ -n $pending_back ]]; then
    say "the last back to $(name "$pending_back") did not finish, cut off or failed: run it again; for \`back\` see the last line"
  fi
  if ! look; then
    say "server: not known"
    unknown=1
  else
    ((${#containers[@]} < 2)) || say "more than one server container: a start was cut off; run the command again"
    case $c_state in
      running)
        answers && ready_now=yes
        [[ $c_health == healthy ]] && good=yes
        say "server: $(name "$c_image"), since $c_since, restarts $c_restarts, healthy $good, ready $ready_now"
        ;;
      restarting) say "server: $(name "$c_image") fails and starts again, restarts $c_restarts" ;;
      *) say "server: not running" ;;
    esac
  fi
  for service in postgres redis; do
    said=0
    health_of "$service" || said=$?
    case $said in
      0) say "$service: healthy" ;;
      1) say "$service: not healthy" ;;
      *) say "$service: not known"; unknown=1 ;;
    esac
  done
  [[ -z $live ]] || say "chosen: $(name "$live")"
  if [[ $c_state == running && -z $pending_deploy$pending_back && -n $live && $c_image != "$live" ]]; then
    say "changed by hand: what runs is not the chosen version"
  fi
  if ((unknown)); then say "back would start: not known"; return 1; fi
  if [[ -z $pending_deploy$pending_back && $busy == no && -n $live && $live != "$ready" ]] && ! serves "$live"; then
    say "the chosen version failed: \`server up -d\` would start it again"
  fi
  # The same rule as `back`, on what it would settle first.
  was=$pending_back
  keep
  if unsettled; then
    [[ -z $ready || $ready == "$live" ]] || previous=$ready
    ready=$live pending_deploy="" pending_back=""
  fi
  choose
  if [[ -z $choice ]] || { [[ -n $was && $was == "$ready" ]] && serves "$was"; }; then
    say "back would start: nothing"
  elif serves "$choice"; then
    say "back would start: nothing new, $(name "$choice") is in service"
  elif ! ask_database; then
    say "back would start: not known"
    return 1
  elif allowed "$choice" back; then
    say "back would start: $(name "$choice")"
  else
    say "back is refused: $why"
  fi
}

# The lock is not on the settings file, which an editor may replace. It ends with the process; `status` only asks for it.
command=$2
busy=no
lock=$lock_dir/$project-command.lock
(: >>"$lock") 2>/dev/null || fail "lock_not_opened: $lock"
exec 9<"$lock"
if [[ $command == status ]]; then
  if flock -n -s 9; then flock -u 9; else busy=yes; fi
else
  flock -w 2 9 || fail "another_is_running: a deploy or back is under way"
fi
dk version >/dev/null || unanswered
case $command in
  status) status ;;
  deploy) deploy "$3" ;;
  back) back ;;
esac
