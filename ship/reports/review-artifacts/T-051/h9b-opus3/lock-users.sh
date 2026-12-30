#!/usr/bin/env bash
# F-T-051-1100 again: look.sh itself, started by two users of one machine one after the other, in a container without a
# network (bash 5.2 and GNU coreutils of Debian), with /run/lock as Debian and Ubuntu make it (1777) and as others do (0755).
# No docker and no curl in there: "looked" means that it came past both locks. The second user takes the first one's
# settings file when it is root, as a person would who tries by hand and then lets the timer use the same file.
# Usage, from the root of the worktree: flock -w 7000 /tmp/yaarian-tests-a.lock bash data/h9b-review3/lock-users.sh
set -u
look="$PWD/projects/yaarian/infra/server/look.sh"
try() { # mode of /run/lock, first user, second user, umask of the first
  docker run --rm --pull never --name yaarian-set-rev9-o-lock --network none --user 0 --tmpfs "/run/lock:mode=$1" \
    -v "$look:/look.sh:ro" --entrypoint bash yaarian-backend:t051-h9a -c '
      look() { # user, settings file
        [ -e "$2" ] || { printf "YAARIAN_LOOK_PROJECT=x\n" >"$2"; chmod 600 "$2"; chown "$1" "$2"; }
        case "$(setpriv --reuid "$1" --regid "$1" --clear-groups bash /look.sh "$2")" in
          "lock not ok") echo "lock not ok" ;; *"ready not ok"*) echo "looked" ;; *) echo "something else" ;;
        esac
      }
      second=/tmp/settings-'"$3"'; [ '"$3"' = 0 ] && second=/tmp/settings-'"$2"'
      umask '"$4"'
      first="$(look '"$2"' /tmp/settings-'"$2"')"
      echo "/run/lock '"$1"', umask '"$4"': user '"$2"': $first; then user '"$3"': $(look '"$3"' "$second"), a minute later: $(look '"$3"' "$second")"'
}
echo "fs.protected_regular=$(cat /proc/sys/fs/protected_regular)"
try 1777 1000 0 022
try 1777 0 1000 022
try 1777 1000 0 077
try 1777 0 1000 077
try 0755 0 1000 022
