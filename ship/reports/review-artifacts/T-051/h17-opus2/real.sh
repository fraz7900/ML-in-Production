#!/usr/bin/env bash
# The README's "An image that must not count" at b7643a0be with real containers. Usage: real.sh o1 | o2 | o3 | down
#   o1  the damaged image is `:live` (and marked) while another version serves
#   o2  the damaged image has only a second, stopped container, and its yaarian-backend tag was given to a new build
#   o3  F-T-051-1421: a damaged image with only a mark, another image only in a stopped container
# What differs from the README: the project name, the folder of the copied files, `--pull never` at every `up`.
# A settings value in any output is reported as LEAK and not printed.
here=$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")
T=h17-rev2-o

choose() {
  P=yaarian-set-rev15-$1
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
  printf '%s\n' "$out" | grep -v -E '^(first-test[^ ]*|t051-h1[^ ]*|t051-h3a|h17-rev2-a[^ ]*): |^ (Container|Network|Image) .*(Waiting|Creating|Starting|Stopping|Removing) *$' | sed 's/^/    /'
}
# Step 2's command for the containers, letter by letter as in the README.
holds() { server ps -a -q backend | xargs -r docker inspect -f '{{slice .Id 0 12}} {{slice .Image 7 19}} {{.State.Status}}'; }
id_of() { docker image ls yaarian-backend --format '{{.Tag}} {{.ID}}' | grep "^$1 " | cut -d ' ' -f 2; }
started_at() { docker inspect "$P-backend-1" --format '{{.State.StartedAt}} restarts {{.RestartCount}}'; }
last_two() { "$@" 2>&1 | tail -n 2 | tr '\n' ' '; }
migrations() {
  printf '    database: %s\n' "$(last_two server exec postgres psql -U yaarian_server -d yaarian -Atc 'SELECT filename FROM schema_migrations ORDER BY 1')"
  printf '    image %s: %s\n' "$1" "$(last_two docker run --rm --pull never --network none --entrypoint ls "yaarian-backend:$1" /app/services/backend/migrations)"
}

live_while_another_serves() {
  choose o1
  try server up -d --wait --pull never postgres redis
  try command_ deploy $T-b
  bad=$(id_of $T-dmg)
  note "the state: the damaged image $bad gets a mark and :live by hand, b goes on to serve"
  try docker tag "yaarian-backend:$T-dmg" "$P:started-$bad"
  try docker tag "yaarian-backend:$T-dmg" "$P:live"
  since=$(started_at)
  try command_ status
  try command_ deploy $T-b
  note "steps 1 and 2"
  try docker image ls yaarian-backend
  try docker image ls "$P"
  try holds
  note "step 3: the container that runs is of another image, so it is passed over. Step 4: no container of its own"
  try docker rmi "$P:started-$bad"
  note "stopped here"
  try command_ deploy $T-b
  try docker rmi "$P:live"
  note "stopped here: no :live, b still serves; status, and server up -d"
  try command_ status
  try server up -d --pull never
  try holds
  note "step 5"
  try command_ deploy $T-b
  try docker image ls "$P"
  printf '    the server was never stopped: %s\n' "$([[ $since == "$(started_at)" ]] && echo yes || echo no)"
  note "the stop time that docker stop takes from the container (step 4 for one that runs)"
  try docker inspect "$P-backend-1" --format 'StopTimeout {{.Config.StopTimeout}}'
  note "at the end once more"
  try command_ status
  try command_ deploy $T-b
  try docker image inspect "yaarian-backend:$T-dmg" --format 'the damaged image is still here: {{.RepoTags}}'
}

second_stopped() {
  choose o2
  try server up -d --wait --pull never postgres redis
  try command_ deploy $T-b
  since=$(started_at)
  bad=$(id_of $T-dmg2)
  note "the state: a second container of the damaged image $bad was started by hand beside b, and stopped; :live is b again"
  try docker tag "yaarian-backend:$T-dmg2" "$P:live"
  try server up -d --no-deps --no-recreate --scale backend=2 --pull never backend
  sleep 4
  try docker stop "$P-backend-2"
  try docker tag "yaarian-backend:$T-b" "$P:live"
  note "its tag goes to a new build, as somebody does who builds the damaged version again"
  try docker build -q --network none --pull=false -t "yaarian-backend:$T-dmg2" "$here/images/dmg2-again"
  try command_ status
  try command_ deploy $T-b
  note "steps 1 and 2: the refusal names only the id"
  try docker image ls yaarian-backend
  try docker image ls "$P"
  try holds
  note "step 3: the container that runs is of another image. Step 4: a name that is not there yet, then the container"
  try docker tag "$bad" "yaarian-backend:$T-kept"
  try docker image ls yaarian-backend
  note "stopped here"
  try command_ deploy $T-b
  box=$(holds | grep " $bad " | cut -d ' ' -f 1)
  try docker rm "$box"
  try holds
  note "step 5"
  try command_ deploy $T-b
  printf '    the server was never stopped: %s\n' "$([[ $since == "$(started_at)" ]] && echo yes || echo no)"
  note "at the end once more"
  try command_ status
  try command_ deploy $T-b
  note "and a new version, the one built again"
  try command_ deploy $T-dmg2
  try docker image inspect "yaarian-backend:$T-kept" --format 'the damaged image is still here: {{.RepoTags}}'
}

only_record() {
  choose o3
  try server up -d --wait --pull never postgres redis
  note "the state: right was started by hand and stopped; its container is its only record; the damaged image has only a mark"
  sed -i "s|^YAARIAN_BACKEND_IMAGE=.*|YAARIAN_BACKEND_IMAGE=yaarian-backend:$T-right|" "$file"
  try server up -d --wait --pull never backend
  try server stop backend
  sed -i "s|^YAARIAN_BACKEND_IMAGE=.*|YAARIAN_BACKEND_IMAGE=$P:live|" "$file"
  bad=$(id_of $T-dmg)
  try docker tag "yaarian-backend:$T-dmg" "$P:started-$bad"
  try command_ deploy $T-wrong
  migrations $T-wrong
  note "steps 1 and 2: only the mark; to step 4"
  try docker image ls "$P"
  try holds
  try docker rmi "$P:started-$bad"
  note "step 5: must be refused with migration_changed"
  try command_ deploy $T-wrong
  try holds
  try server exec postgres psql -U yaarian_server -d yaarian -Atc "SELECT to_regclass('try_right'), to_regclass('try_wrong')"
  note "at the end once more: status, the right one, and the wrong one after that"
  try command_ status
  try command_ deploy $T-right
  try command_ deploy $T-wrong
  try command_ status
}

down() {
  local name tag
  for name in o1 o2 o3; do
    choose "$name"
    try server down
    for tag in $(docker image ls --format '{{.Tag}}' "$P"); do try docker rmi "$P:$tag"; done
  done
  for tag in b right wrong dmg dmg2 kept; do try docker rmi "yaarian-backend:$T-$tag"; done
}

case ${1:-} in
  o1) live_while_another_serves ;;
  o2) second_stopped ;;
  o3) only_record ;;
  down) down ;;
  *) echo "usage: real.sh o1 | o2 | o3 | down" >&2; exit 2 ;;
esac
