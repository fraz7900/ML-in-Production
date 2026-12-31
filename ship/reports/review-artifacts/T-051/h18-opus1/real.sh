#!/usr/bin/env bash
# The README's "An image that must not count" at b34ba4d16 with real containers. Usage: real.sh commits | o1 | o2 | down
#   commits  step 3's question for the commit, for images with, without, with an `unknown` one and with no labels at all
#   o1       the running container's image, and a stopped one's, has lost its last name (F-T-051-1429, 1437, 1414)
#   o2       two damaged images, one serves with mark and :live, the other has only a mark (F-T-051-1430, 1438)
# What differs from the README: the project name, the folder of the copied files, `--pull never` at every `up`.
# A settings value in any output is reported as LEAK and not printed.
here=$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")
T=h18-rev-o

choose() {
  P=yaarian-small-rev-$1
  dir=$here/$1
  file=$dir/server.env
}
server() { env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV="$file" docker compose -p "$P" --env-file "$file" -f "$dir/docker-compose.yml" "$@"; }
command_() { bash "$dir/yaarian.sh" "$file" "$@"; }
note() { printf '\n# %s\n' "$*"; }
try() {
  local out code since=$SECONDS
  out=$("$@" 2>&1)
  code=$?
  [[ $out != *onlyatry* ]] || out="LEAK: a settings value was printed"
  printf '$ %s   -> %s (%s s)\n' "$*" "$code" "$((SECONDS - since))"
  printf '%s\n' "$out" | grep -v -E '^(first-test[^ ]*|t051-h[^ ]*|h18-rev-a[^ ]*): |^ (Container|Network|Image) .*(Waiting|Creating|Starting|Stopping|Removing) *$' | sed 's/^/    /'
}
holds() { server ps -a -q backend | xargs -r docker inspect -f '{{slice .Id 0 12}} {{slice .Image 7 19}} {{.State.Status}}'; }
id_of() { docker image ls yaarian-backend --format '{{.Tag}} {{.ID}}' | grep "^$1 " | cut -d ' ' -f 2; }
commit_of() { docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "yaarian-backend:$1"; }
migrations() {
  try server exec postgres psql -U yaarian_server -d yaarian -Atc 'SELECT count(*), max(filename) FROM schema_migrations'
  printf '    image %s: %s\n' "$1" "$(docker run --rm --pull never --network none --entrypoint ls "yaarian-backend:$1" /app/services/backend/migrations | tail -n 1)"
}
image_line() { sed -i "s|^YAARIAN_BACKEND_IMAGE=.*|YAARIAN_BACKEND_IMAGE=$1|" "$file"; }

commits() {
  for one in $T-good $T-none $T-unknown first-test t051-h9a $T-nothere; do try commit_of "$one"; done
}

lost_name() {
  choose o1
  try server up -d --wait --pull never postgres redis
  note "the state: $T-lone started by hand (no mark), a second container of it stopped; then its only name goes to a new build"
  image_line "yaarian-backend:$T-lone"
  try server up -d --wait --no-deps --pull never backend
  bad=$(id_of $T-lone)
  try server create --no-recreate --scale backend=2 --pull never backend
  image_line "$P:live"
  try docker build -q --network none --pull=false -t "yaarian-backend:$T-lone" "$here/images/lone-again"
  try holds
  try command_ status
  try command_ deploy $T-good
  note "steps 1 and 2"
  printf '    the id now under the old name: %s; the lost one: %s\n' "$(id_of $T-lone)" "$bad"
  try docker image ls "$P"
  try holds
  note "step 3: migrations, status, then the commit asked of the image itself"
  migrations $T-good
  for one in $T-good $T-none $T-unknown; do try commit_of "$one"; done
  note "step 4"
  try docker tag "$bad" "yaarian-backend:$T-kept"
  running=$(holds | grep " $bad running" | cut -d ' ' -f 1)
  for box in $(holds | grep " $bad " | grep -v running | cut -d ' ' -f 1); do try docker rm "$box"; done
  try holds
  try docker stop "$running"
  try docker rm "$running"
  try holds
  note "step 5: first the two that the question of step 3 would have refused, then the good one"
  try command_ deploy $T-none
  try command_ deploy $T-unknown
  try command_ deploy $T-good
  try command_ status
}

two_damaged() {
  choose o2
  try server up -d --wait --pull never postgres redis
  bad=$(id_of $T-dmg)
  bad2=$(id_of $T-dmg2)
  note "the state: dmg ($bad) serves with mark and :live, dmg2 ($bad2) has only a mark"
  try docker tag "yaarian-backend:$T-dmg" "$P:started-$bad"
  try docker tag "yaarian-backend:$T-dmg" "$P:live"
  try docker tag "yaarian-backend:$T-dmg2" "$P:started-$bad2"
  try server up -d --wait --pull never
  try command_ status
  try command_ deploy $T-good
  note "steps 1 to 3 for the first"
  try docker image ls "$P"
  try holds
  migrations $T-good
  try commit_of $T-good
  note "step 4 for the first"
  running=$(holds | grep " $bad running" | cut -d ' ' -f 1)
  try docker stop "$running"
  try docker rm "$running"
  try docker rmi "$P:started-$bad"
  try docker rmi "$P:live"
  note "step 5: names the second one"
  try command_ deploy $T-good
  note "the second one from step 1: only the mark"
  try docker image ls "$P"
  try holds
  try docker rmi "$P:started-$bad2"
  try command_ deploy $T-good
  note "step 6: status with both services up, then with Redis down"
  try command_ status
  try server stop redis
  try command_ status
  try server start redis
}

down() {
  local name tag
  for name in o1 o2; do
    choose "$name"
    try server down --remove-orphans
    for tag in $(docker image ls --format '{{.Tag}}' "$P"); do try docker rmi "$P:$tag"; done
  done
  for tag in good none unknown dmg dmg2 lone kept; do try docker rmi "yaarian-backend:$T-$tag"; done
}

case ${1:-} in
  commits) commits ;;
  o1) lost_name ;;
  o2) two_damaged ;;
  down) down ;;
  *) echo "usage: real.sh commits | o1 | o2 | down" >&2; exit 2 ;;
esac
