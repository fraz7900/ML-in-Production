#!/usr/bin/env bash
# F-T-051-1429 alone: an image whose only name went to a new build, while a stopped container still holds it. Can step 4's
# `docker tag <id> yaarian-backend:<name>` give it a name? Nothing is started. Usage: nameless.sh
here=$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")
image=yaarian-backend:h17-rev2-o-lone
kept=yaarian-backend:h17-rev2-o-lone-kept
box=yaarian-set-rev15-o4-lone
try() {
  local out code
  out=$("$@" 2>&1)
  code=$?
  printf '$ %s   -> %s\n%s\n' "$*" "$code" "$(printf '%s\n' "$out" | sed 's/^/    /')"
}
try docker version --format '{{.Server.Version}}'
try docker build -q --network none --pull=false -t "$image" "$here/images/dmg2"
whole=$(docker image inspect "$image" --format '{{.Id}}')
short=${whole:7:12}
try docker create --name "$box" --pull never --network none "$image"
try docker build -q --network none --pull=false -t "$image" "$here/images/dmg2-again"
try docker inspect "$box" --format '{{slice .Image 7 19}} {{.State.Status}}'
try docker image inspect "$short" --format '{{.Id}}'
try docker tag "$short" "$kept"
try docker tag "$whole" "$kept"
try docker rm "$box"
try docker rmi "$image"
try docker image ls yaarian-backend --filter reference="yaarian-backend:h17-rev2-o-lone*"
