#!/usr/bin/env bash
# The README's "An image that must not count" with real containers. Usage: real.sh o1 | o2 | down
# What differs from the README: the project name, the folder of the copied files, and `--pull never` at every `up`.
# A settings value in any output is reported as LEAK and not printed.
here=$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")
T=h17-rev-o

choose() {
  P=yaarian-set-rev14-$1
  dir=$here/$1
  file=$dir/server.env
}
server() { env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV="$file" docker compose -p "$P" --env-file "$file" -f "$dir/docker-compose.yml" "$@"; }
command_() { bash "$dir/yaarian.sh" "$file" "$@"; }

note() { printf '\n# %s\n' "$*"; }
# Runs what follows, prints it, its answer and its exit code. Lines of `status` about images of others are left out.
try() {
  local out code since=$SECONDS
  out=$("$@" 2>&1)
  code=$?
  [[ $out != *onlyatry* ]] || out="LEAK: a settings value was printed"
  printf '$ %s   -> %s (%s s)\n' "$*" "$code" "$((SECONDS - since))"
  printf '%s\n' "$out" | grep -v -E '^(first-test[^ ]*|t051-h1[^ ]*|t051-h3a|h17-rev-a[^ ]*|h17-[^r][^ ]*): |^ (Container|Network|Image) .*(Waiting|Creating|Starting|Stopping|Removing) *$' | sed 's/^/    /'
}
facts() {
  printf '    FACTS server: %s; marks: %s\n' \
    "$(docker ps -a --filter "label=com.docker.compose.project=$P" --filter label=com.docker.compose.service=backend --format '{{.Names}} {{.Status}}')" \
    "$(docker image ls --format '{{.Tag}}={{.ID}}' "$P" | tr '\n' ' ')"
}
id_of() { docker image inspect "yaarian-backend:$1" --format '{{.Id}}' | cut -c 8-19; }
last_two() { "$@" 2>&1 | tail -n 2 | tr '\n' ' '; }
by_hand() { # the README's "Refused and you still want it", steps 4 and 5: how such an image came to serve
  try docker tag "yaarian-backend:$1" "$P:started-$(id_of "$1")"
  try docker tag "yaarian-backend:$1" "$P:live"
  try server up -d --wait --pull never
}

damaged_serves() {
  choose o1
  try server up -d --wait --pull never postgres redis
  try command_ deploy t051-h9a
  note "the damaged image is started by hand, is :live, has its mark and serves; then it loses its yaarian-backend tag"
  by_hand $T-dmg
  bad=$(id_of $T-dmg)
  try docker rmi "yaarian-backend:$T-dmg"
  facts
  try command_ status
  try command_ deploy $T-b
  try command_ deploy $T-b
  note "step 1: what the database has, what the chosen image has (the last two lines of each)"
  printf '    database: %s\n' "$(last_two server exec postgres psql -U yaarian_server -d yaarian -Atc 'SELECT filename FROM schema_migrations ORDER BY 1')"
  printf '    image:    %s\n' "$(last_two docker run --rm --pull never --network none --entrypoint ls "yaarian-backend:$T-b" /app/services/backend/migrations)"
  note "step 2: it has no yaarian-backend tag; the id is the one that docker image ls shows"
  try docker image ls "$P"
  try docker tag "$bad" "yaarian-backend:$T-dmg"
  note "stopped after step 2"
  try command_ deploy $T-b
  note "step 3, piece by piece, and the command after each piece, as somebody who breaks off there"
  try server stop backend
  facts
  try command_ deploy $T-b
  try server rm -f backend
  facts
  try command_ deploy $T-b
  try docker image ls "$P"
  note "a mistyped id"
  try docker rmi "$P:started-000000000000"
  try docker rmi "$P:started-$bad"
  try command_ deploy $T-b
  try docker rmi "$P:live"
  facts
  note "stopped after step 3: status, and what server up -d does without :live"
  try command_ status
  try server up -d --pull never
  facts
  note "step 4, first with a mistyped tag"
  try command_ deploy $T-bb
  try command_ deploy $T-b
  facts
  note "at the end once more"
  try command_ status
  try command_ deploy $T-b
  try docker image inspect "yaarian-backend:$T-dmg" --format 'the damaged image is still here: {{.RepoTags}}'
}

other_cases() {
  choose o2
  try server up -d --wait --pull never postgres redis
  try command_ deploy t051-h9a
  try command_ deploy $T-b
  note "a damaged image that has only a mark; b serves and is :live"
  bad=$(id_of $T-dmg)
  try docker tag "yaarian-backend:$T-dmg" "$P:started-$bad"
  try command_ deploy t051-h9a
  since=$(docker inspect "$P-backend-1" --format '{{.State.StartedAt}}')
  note "only its mark is removed; nothing is stopped"
  try docker rmi "$P:started-$bad"
  try command_ status
  printf '    the server was never stopped: %s\n' "$([[ $since == "$(docker inspect "$P-backend-1" --format '{{.State.StartedAt}}')" ]] && echo yes || echo no)"
  try command_ deploy t051-h9a
  note "a damaged image that was never started, as the target"
  try command_ deploy $T-dmg
  facts
  note "a damaged image that applied 048 with no, serves and is :live"
  by_hand $T-dmgn
  bad=$(id_of $T-dmgn)
  try command_ status
  printf '    database: %s\n' "$(last_two server exec postgres psql -U yaarian_server -d yaarian -Atc 'SELECT filename FROM schema_migrations ORDER BY 1')"
  for one in t051-h9a $T-y; do
    printf '    %s: %s\n' "$one" "$(last_two docker run --rm --pull never --network none --entrypoint ls "yaarian-backend:$one" /app/services/backend/migrations)"
  done
  try server stop backend
  try server rm -f backend
  try docker rmi "$P:started-$bad"
  try docker rmi "$P:live"
  note "step 4 with the version that lacks 048, by deploy and by back; then with the right one"
  try command_ deploy t051-h9a
  try command_ back t051-h9a
  try command_ deploy $T-y
  facts
  try command_ status
  try command_ deploy $T-y
  note "a trap for step 5: y says no as well, so back is refused"
  try command_ back t051-h9a
  facts
}

down() {
  local name tag
  for name in o1 o2; do
    choose "$name"
    try server down
    for tag in $(docker image ls --format '{{.Tag}}' "$P"); do try docker rmi "$P:$tag"; done
  done
  for tag in b y dmg dmgn; do try docker rmi "yaarian-backend:$T-$tag"; done
}

case ${1:-} in
  o1) damaged_serves ;;
  o2) other_cases ;;
  down) down ;;
  *) echo "usage: real.sh o1 | o2 | down" >&2; exit 2 ;;
esac
