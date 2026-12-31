#!/usr/bin/env bash
# A new version of the server, back to another, and status (T-051 H6). See README.md here. Usage:
#   yaarian.sh <settings file> deploy <tag> | back <tag> | status        exit 0 done, 1 not done, 2 wrong use
#
# It remembers two kinds of image tags and nothing else. What Docker runs is always asked, never noted.
#   yaarian-server:live           the chosen version, `server up -d` starts it; moved just before a start
#   yaarian-server:started-<id>   this image was started; set before its start, never moved and never removed here
# The images that count are those with one of these tags and those of the server's containers that were ever started (one
# that never ran has applied nothing, and goes without a mark). An image X may be started
# if each of its migration files is the same in every counting image that has the name, and, for each migration of the
# database that X lacks: some counting image has it, every one that has it says `-- back: yes` in its first line, and X
# has no migration that the database does not. `deploy` also asks that X lacks none.

# Once more with only PATH and HOME: no variable or exported function of the caller's shell acts below.
[[ ${1:-} == --clean ]] || exec /usr/bin/env -i PATH="$PATH" HOME="${HOME:-/}" bash -- "${BASH_SOURCE[0]}" --clean "$@"
shift
set -euo pipefail
project=yaarian-server
lock_dir=/run/lock
ready_seconds=60
max_restarts=3

usage() {
  echo "usage: yaarian.sh <settings file> deploy <tag> | back <tag> | status; \`status\` lists what \`back\` can start" >&2
  exit 2
}
say() { printf '%s\n' "$*"; }
# Fixed words first, so that a fault can be searched for. Nothing that Docker prints is ever passed on.
fail() { printf 'fault: %s\n' "$*" >&2; exit 1; }
unanswered() { fail "docker_does_not_answer"; }
trap 'say "cut off: ask status, then run the same command again" >&2; exit 1' INT TERM HUP

[[ $# -ge 2 && -f $1 && -r $1 ]] || usage
case "$2:$#" in
  deploy:3 | back:3) [[ $3 =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || usage ;;
  status:2) ;;
  *) usage ;;
esac
file=$(realpath -- "$1")
dir=$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")
(( (8#$(stat -c %a -- "$file") & 8#044) == 0 )) || fail "settings_file_readable_by_others: chmod 600 it"
export YAARIAN_SERVER_ENV="$file"

# Every call of Docker has a time limit, and while a start is waited for, no more than what is left of that wait.
limit=30
deadline=0
dk() {
  local seconds=$limit
  ((deadline == 0 || deadline - SECONDS >= seconds)) || seconds=$((deadline - SECONDS))
  ((deadline == 0 || SECONDS < deadline)) || return 124
  timeout --foreground -k 5 "$seconds" docker "$@" 2>/dev/null
}
compose() { dk compose -p "$project" --env-file "$file" -f "$dir/docker-compose.yml" "$@"; }

id_of() { dk image ls -q --no-trunc "$1"; }
tag() { dk tag "$1" "$project:$2" >/dev/null || fail "tag_not_set: $2; see \`status\`"; }
mark() { tag "$1" "started-${1:7:12}"; }
read_marks() {
  local out one image
  live="" started=()
  out=$(dk image ls --no-trunc --format '{{.Tag}} {{.ID}}' "$project") || return 1
  while read -r one image; do
    [[ $one != live ]] || live=$image
    [[ $one != started-* ]] || started+=("$image")
  done <<<"$out"
}
gather() {
  local image
  counting=()
  for image in "${started[@]}" "$live" "${used[@]}"; do
    [[ -z $image || " ${counting[*]} " == *" $image "* ]] || counting+=("$image")
  done
}

# What a person calls an image: `tag_of` (a yaarian-backend tag) and `revision` (its commit). Each image is asked once,
# also when that fails: then it has no `revision`. Never call this inside `$( )`, which would forget the answer.
declare -A tag_of=() revision=()
ask_name() {
  local info tags commit one
  [[ -z ${tag_of[$1]+asked} ]] || { [[ -n ${revision[$1]+told} ]]; return; }
  tag_of[$1]=${1:7:12}
  info=$(dk image inspect "$1" --format '{{join .RepoTags " "}}|{{index .Config.Labels "org.opencontainers.image.revision"}}') ||
    return 1
  IFS='|' read -r tags commit <<<"$info"
  for one in $tags; do
    if [[ $one == yaarian-backend:* ]]; then tag_of[$1]=${one#*:}; break; fi
  done
  revision[$1]=$commit
}
# After `ask_name`: image $1 in words, by the tag $2 where the person typed one.
called() {
  if [[ -n ${revision[$1]+told} ]]; then say "${2:-${tag_of[$1]}} (commit ${revision[$1]:0:12})"
  else say "${1:7:12} (not known)"; fi
}

# One look at the server's containers; more than one is left only by a cut. `used` are those that were ever started.
look() {
  local found id out image state health restarts since
  c_image="" c_state=none c_health=none c_restarts=0 c_since="" containers=() used=()
  found=$(compose ps -a -q backend) || return 1
  for id in $found; do
    out=$(dk inspect "$id" --format '{{.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}} {{.State.StartedAt}}') || return 1
    read -r image state health restarts since <<<"$out"
    containers+=("$id")
    [[ $since == 0001-01-01* ]] || used+=("$image")
    [[ $c_state == @(running|restarting|paused) ]] && continue
    c_image=$image c_state=$state c_health=$health c_restarts=$restarts c_since=$since
  done
}
# /readyz, asked now: 0 yes, 3 no, anything else means that Docker did not run the question.
answers() {
  compose exec -T backend node -e \
    "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz', { signal: AbortSignal.timeout(5000) }).then((r) => process.exit(r.ok ? 0 : 3), () => process.exit(3))"
}
serving() { # of what `look` saw: 0 yes, 1 no, 2 not known. Restarts do not count here.
  local said=0
  [[ $c_state == running && $c_health == healthy ]] || return 1
  answers >/dev/null || said=$?
  case $said in 0) return 0 ;; 3) return 1 ;; *) return 2 ;; esac
}

health_of() { # 0 healthy, 1 not, 2 not known
  local id health
  id=$(compose ps -a -q "$1") || return 2
  [[ -n $id ]] || return 1
  health=$(dk inspect "$id" --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}') || return 2
  [[ -n $health ]] || return 2
  [[ $health == healthy ]]
}
# What `deploy` and `back` need before anything: 0 fine, 1 refused, 2 not known. `why` is the first of these, and
# `health` what `status` shows of the two services.
declare -A health=()
note() { ((result != 0)) || result=$1 why=$2; }
preconditions() {
  local out said=0 service result=0
  why=""
  out=$(compose config --images) || said=$?
  if ((said == 124 || said == 137)); then
    note 2 docker_does_not_answer
  elif ((said != 0)); then
    note 1 "settings_not_usable: Compose cannot use the settings file; see server.env.example"
  elif [[ $'\n'$out$'\n' != *$'\n'"$project:live"$'\n'* ]]; then
    note 1 "settings_image_not_live: the settings file must say YAARIAN_BACKEND_IMAGE=$project:live"
  fi
  for service in postgres redis; do
    said=0
    health_of "$service" || said=$?
    case $said in
      0) health[$service]=healthy ;;
      1) health[$service]="not healthy"; note 1 "${service}_not_healthy: see \`server logs $service\`" ;;
      *) health[$service]="not known"; note 2 docker_does_not_answer ;;
    esac
  done
  return "$result"
}

# `db`: the names of the migrations that the database has. Where the last `look` saw no server that runs, it first waits,
# at most 10 s, for the lock that the server holds while it applies one (db.ts): so a statement that a cut-off start left
# behind is seen. A running server may hold that lock and is not waited for.
psql_in_set() {
  local lock=""
  [[ $c_state == @(running|restarting|paused) ]] || lock="SET lock_timeout = '10s'; SELECT pg_advisory_xact_lock(786195022); "
  compose exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U yaarian_server -d yaarian -c "$lock$1"
}
ask_database() {
  local has one
  db=""
  has=$(psql_in_set "SELECT to_regclass('schema_migrations') IS NOT NULL") || return 1
  has=${has//$'\n'/}
  [[ $has == f ]] && return 0
  [[ $has == t ]] || return 1
  db=$(psql_in_set "SELECT filename FROM schema_migrations ORDER BY 1") || return 1
  for one in $db; do [[ $one =~ ^[0-9]{3}_[a-z_]+\.sql$ ]] || return 1; done
}

# The migrations of an image: `names[image]`, and `sum` and `line` (the first one) by "image file". The server is not
# started and gets no settings. Each image is asked once, also when that fails.
declare -A names=() sum=() line=() unread=()
list='cd /app/services/backend/migrations || exit 1
for f in *.sql; do
  [ -f "$f" ] || exit 1
  s=$(sha256sum "$f") || exit 1
  l=$(head -n 1 "$f") || exit 1
  printf "%s %s %s\n" "$f" "${s%% *}" "$l"
done'
load() {
  local rows row one hash first all=""
  [[ -z ${names[$1]+read} ]] || return 0
  [[ -z ${unread[$1]+read} ]] || return 1
  unread[$1]=yes
  rows=$(limit=60 dk run --rm --pull never --network none --read-only --entrypoint sh "$1" -c "$list") || return 1
  # Cut by hand: `read` into three names would drop a blank at the end of the first line.
  while IFS= read -r row; do
    one=${row%% *} row=${row#* }
    hash=${row%% *} first=${row#* }
    [[ $one =~ ^[0-9]{3}_[a-z_]+\.sql$ && $hash =~ ^[0-9a-f]{64}$ ]] || return 1
    sum["$1 $one"]=$hash line["$1 $one"]=${first%$'\r'} all+=" $one"
  done <<<"$rows"
  names[$1]=$all
}

# The rule, for `deploy`, `back`, the way back and `status`: may image $1 be started? 0 yes, 1 refused, 2 not known.
# Sets `why`, and `lacks` to the migrations of the database that the image does not have. $2 is the tag that was typed.
verdict() {
  local image one found text x bad=()
  why="" lacks=()
  # Every name first: a sentence with a blank in it would read as a refusal.
  for image in "$1" "${counting[@]}"; do
    ask_name "$image" || { why="image_not_read: ${image:7:12}"; [[ $image != "$1" || -z ${2:-} ]] || why+=", tag $2"; return 2; }
  done
  x=$(called "$1" "${2:-}")
  [[ ${revision[$1]} =~ ^[0-9a-f]{7,40}$ ]] || { why="image_without_commit: $x"; return 1; }
  for image in "$1" "${counting[@]}"; do
    load "$image" || { [[ $image == "$1" ]] || x=$(called "$image"); why="image_not_read: $x"; return 2; }
  done
  for one in ${names[$1]}; do
    for image in "${counting[@]}"; do
      [[ ${sum["$image $one"]-${sum["$1 $one"]}} == "${sum["$1 $one"]}" ]] && continue
      why="migration_changed: $one differs between $x and $(called "$image"); a changed migration needs a new file name"
      return 1
    done
  done
  for one in $db; do
    [[ -z ${sum["$1 $one"]-} ]] || continue
    lacks+=("$one") found=""
    for image in "${counting[@]}"; do
      [[ -n ${sum["$image $one"]-} ]] || continue
      found=yes text=${line["$image $one"]}
      [[ $text != "-- back: yes" ]] || continue
      if [[ $text == "-- back:"* ]]; then text="says \"${text:0:200}\""; else text="has no \`-- back:\` line"; fi
      bad+=("migration_no_back: $one of $(called "$image") $text")
      break
    done
    [[ -n $found ]] || bad+=("migration_unknown: $one: no started image has this file")
  done
  if ((${#bad[@]})); then
    why="$(printf '%s; ' "${bad[@]}")the database does not go back, see README.md"
    return 1
  fi
  ((${#lacks[@]})) || return 0
  for one in ${names[$1]}; do
    [[ $'\n'$db$'\n' == *$'\n'"$one"$'\n'* ]] && continue
    why="migration_mixed: $x lacks ${lacks[*]} and has $one, which the database does not; see README.md"
    return 1
  done
}
permit() { # image $1, as command $2, asked for as tag $3
  verdict "$1" "$3" || return
  [[ $2 == back ]] || ((${#lacks[@]} == 0)) ||
    { why="migration_missing_in_image: the database has ${lacks[*]} and $(called "$1" "$3") does not; only \`back $3\` starts it"; return 1; }
}

# Stops the server and looks, also where the stop failed, and ends here unless both went well. $1: `old` or `failed`.
stop_server() {
  local said=0
  limit=90 compose stop backend >/dev/null || said=$?
  if look; then
    [[ $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped: ${2:-}see \`server logs backend\`"
    ((said != 0)) || return 0
  fi
  fail "${1}_server_not_seen_stopped: it may be stopped; see \`status\`"
}
# Waits for image $1 to be in service: `ready_seconds` for the whole wait, and an answer after that does not count.
await() {
  deadline=$((SECONDS + ready_seconds))
  while ((SECONDS < deadline)); do
    if look; then
      ((c_restarts < max_restarts)) || break
      if [[ $c_image == "$1" ]] && serving && ((SECONDS < deadline)); then deadline=0; return 0; fi
    fi
    ((deadline - SECONDS > 1)) || break
    sleep 1
  done
  deadline=0
  return 1
}
# Starts image $1 in place of what `look` saw. What was started gets its mark before it can be lost from sight.
launch() {
  local one
  for one in "${used[@]}" "$live" "$1"; do [[ -z $one ]] || mark "$one"; done
  for one in "${containers[@]}"; do dk rm "$one" >/dev/null || fail "old_container_not_removed: see \`status\`"; done
  tag "$1" live
  limit=60 compose up -d --no-deps --force-recreate --pull never backend >/dev/null || return 1
  await "$1"
}

change() { # command $1, tag $2
  local target was="" said=0
  target=$(id_of "yaarian-backend:$2") || unanswered
  [[ -n $target ]] || fail "image_missing: yaarian-backend:$2 is not on this machine"
  preconditions || fail "$why. Nothing was changed"
  look && read_marks || unanswered
  ask_database || fail "database_not_asked: see \`server logs postgres\`. Nothing was changed"
  gather
  permit "$target" "$1" "$2" || fail "$why. Nothing was changed"
  serving || said=$?
  ((said != 2)) || unanswered
  ((said != 0)) || was=$c_image
  if [[ $was == "$target" ]] && ((${#containers[@]} == 1)); then
    if [[ $live == "$target" ]]; then say "$(called "$target" "$2") is running already"; return 0; fi
    [[ -z $live ]] || mark "$live"
    tag "$target" live
    say "$(called "$target" "$2") is running already; it is the chosen one now"
    return 0
  fi

  stop_server old "nothing new was started; "
  ask_database || fail "database_not_asked: the server is left stopped; see \`server logs postgres\` and run it again"
  gather
  permit "$target" "$1" "$2" || fail "$why. The server is left stopped"
  if launch "$target"; then say "ready: $(called "$target" "$2")"; return 0; fi
  stop_server failed
  say "it did not become ready; see \`server logs backend\`"
  if [[ -n $was && $was != "$target" ]]; then
    why=docker_does_not_answer
    if ! ask_database; then
      say "no way back: database_not_asked"
    elif ! { read_marks && gather && verdict "$was"; }; then
      say "no way back: $why"
    elif launch "$was"; then
      say "not deployed. Back in service: $(called "$was")"
      return 1
    else
      stop_server failed
      say "no way back: the version before did not become ready either"
    fi
  fi
  say "left stopped. \`status\` says what can be started"
  return 1
}

# Changes nothing, and says what `deploy` and `back` would do, with their functions. What could not be asked is
# `not known`, and then it ends with 1.
status() {
  local unknown=0 refused="" said=0 asked=yes blind=no fine=yes shown ready one image tags known=" "
  [[ $busy == no ]] || refused=another_is_running
  preconditions || said=$?
  ((said != 1)) || refused=${refused:-${why%%:*}}
  ((said != 2)) || unknown=1 blind=yes
  ((said == 0)) && [[ -z $refused ]] || fine=no
  [[ ${health[*]} != *"not known"* ]] || unknown=1
  if look; then
    ((${#containers[@]} < 2)) || say "more than one server container: a start was cut off; run the command again"
    if [[ $c_state == @(running|restarting) ]]; then
      ask_name "$c_image" || unknown=1
      shown=$(called "$c_image")
      if [[ $c_state == restarting ]]; then
        say "server: $shown fails and starts again, restarts $c_restarts"
      else
        said=0
        answers >/dev/null || said=$?
        case $said in 0) ready=yes ;; 3) ready=no ;; *) ready="not known" unknown=1 ;; esac
        # `deploy` stops at this silence too, where the server is healthy.
        [[ $ready != "not known" || $c_health != healthy ]] || blind=yes
        if [[ $c_health == healthy ]]; then said=yes; else said=no; fi
        say "server: $shown, since $c_since, restarts $c_restarts, healthy $said, ready $ready"
      fi
    elif [[ $c_state == paused ]]; then
      say "server: paused"
    else
      say "server: not running"
    fi
  else
    say "server: not known"
    asked=no unknown=1
  fi
  say "postgres: ${health[postgres]}"
  say "redis: ${health[redis]}"
  if ! read_marks; then
    say "chosen: not known"
    asked=no unknown=1
  elif [[ -n $live ]]; then
    ask_name "$live" || unknown=1
    say "chosen: $(called "$live")"
    [[ $asked == no || $fine == no || $c_state == paused || ($c_state == running && $c_image == "$live") ]] ||
      say "\`server up -d\` would start the chosen one"
  fi
  if [[ -n $refused ]]; then
    say "deploy and back are refused now: $refused"
    return "$unknown"
  fi
  # What `deploy` would stop at is no ground for a promise.
  [[ $blind == no ]] || asked=no
  tags=$(dk image ls --no-trunc --format '{{.Tag}} {{.ID}}' yaarian-backend) || { say "images: not known"; return 1; }
  if [[ $asked == yes ]] && ask_database; then gather; else asked=no unknown=1; fi
  while read -r one image; do
    [[ -n $one && $one != "<none>" ]] || continue
    known+="$image "
    said=2 why=""
    if [[ $asked == yes ]]; then said=0; verdict "$image" "$one" || said=$?; fi
    case $said in
      0) if ((${#lacks[@]})); then say "$one: back"; else say "$one: deploy"; fi ;;
      1) say "$one: refused: $why" ;;
      *) say "$one: not known${why:+: $why}"; unknown=1 ;;
    esac
  done <<<"$tags"
  for image in "${started[@]}"; do
    [[ $known == *" $image "* ]] && continue
    ask_name "$image" || unknown=1
    say "started image $(called "$image") has no tag: \`docker tag ${image:7:12} yaarian-backend:<name>\` names it again"
  done
  return "$unknown"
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
  *) change "$command" "$3" ;;
esac
