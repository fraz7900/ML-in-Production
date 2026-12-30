#!/usr/bin/env bash
# F-T-051-1100: look.sh itself, started by two users of one machine one after the other. In a container without a network,
# with a /run/lock as Debian and Ubuntu make it (1777, a tmpfs) and as others do (0755, root's). The kernel's setting
# fs.protected_regular is the computer's own (2, as Debian and Ubuntu ship it). There is no docker and no curl in there, so
# only the lock line matters: "lock not ok" is said before anything is looked at.
# Usage, from the root of the repository: bash data/h9b-review2/lock-users.sh
set -u
look="${LOOK_UNDER_TEST:-$PWD/projects/yaarian/infra/server/look.sh}"
try() { # mode of /run/lock, first user, second user
  docker run --rm --pull never --name yaarian-set-rev7-o-lock --network none --user 0 --tmpfs "/run/lock:mode=$1" \
    -v "$look:/look.sh:ro" --entrypoint bash yaarian-backend:t051-h9a -c '
      as() { setpriv --reuid "$1" --regid "$1" --clear-groups "${@:2}"; }
      look() {
        [ -e "/tmp/settings-$1" ] || { printf "YAARIAN_LOOK_PROJECT=x\n" >"/tmp/settings-$1"; chmod 600 "/tmp/settings-$1"; chown "$1" "/tmp/settings-$1"; }
        case "$(as "$1" bash /look.sh "/tmp/settings-$1")" in "lock not ok") echo "lock not ok" ;; *"ready not ok"*) echo "looked" ;; *) echo "something else" ;; esac
      }
      repaired() { as "$1" bash -c "[ -e /run/lock/x-look.lock ] || : >>/run/lock/x-look.lock; if exec 9</run/lock/x-look.lock && flock -n 9; then echo taken; else echo not ok; fi" 2>/dev/null; }
      echo "/run/lock '"$1"': user '"$2"': $(look '"$2"'); then user '"$3"': $(look '"$3"'), a minute later: $(look '"$3"'); the lock opened for reading instead: $(repaired '"$3"')"'
}
echo "fs.protected_regular=$(cat /proc/sys/fs/protected_regular)"
try 1777 1000 0
try 1777 0 1000
try 1777 1000 1000
try 0755 1000 0
