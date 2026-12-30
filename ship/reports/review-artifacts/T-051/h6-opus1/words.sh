#!/usr/bin/env bash
# Wrong use, strange paths and what other users can see, against the copy of the script for the real set.
here=$(dirname "$(realpath "$0")")
s="$here/set/yaarian.sh"
mkdir -p "$here/set/a b,c \$x"
cp -p "$here/set/server.env" "$here/set/a b,c \$x/my env"
try() { echo "--- $1"; shift; "$@"; echo "exit $?"; }
cd "$here/set" || exit 1
try "relative path" bash yaarian.sh server.env status
try "strange path" bash "$s" "$here/set/a b,c \$x/my env" status
cd / || exit 1
try "from / with CDPATH, DOCKER_HOST, COMPOSE_FILE, YAARIAN_PG_PORT of the caller" env CDPATH=/tmp DOCKER_HOST=tcp://127.0.0.1:1 COMPOSE_FILE=/none YAARIAN_PG_PORT=1 bash "$s" "$here/set/server.env" status
echo "--- a setting missing (YAARIAN_DB_PASSWORD line left out)"
grep -v '^YAARIAN_DB_PASSWORD=' "$here/set/server.env" > "$here/set/short.env"
chmod 600 "$here/set/short.env"
bash "$s" "$here/set/short.env" status; echo "exit $?"
bash "$s" "$here/set/short.env" deploy t051-h9a; echo "exit $?"
echo "--- marked values in any process line during a status"
bash "$s" "$here/set/server.env" status > /dev/null &
for _ in $(seq 1 40); do ps -eo args | grep -c '[o]nlyatry'; sleep 0.02; done | sort | uniq -c
wait
