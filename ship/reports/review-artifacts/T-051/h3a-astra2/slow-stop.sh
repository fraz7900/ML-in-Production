#!/bin/bash
# Which container is slow to stop while it is still starting? Database in memory; the volume is not used and not touched.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2
export YAARIAN_SERVER_ENV="$S/server.env"
dc() { docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" "$@"; }
mem() { docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" -f "$S/umask/server/docker-compose.try.yml" "$@"; }
took() { local t; t=$(date +%s%N); docker stop -t 12 "yaarian-set-rev2-a-$1-1" >/dev/null; echo "$1 stopped $2 after its start: $(( ($(date +%s%N)-t)/1000000 )) ms, exit $(docker inspect -f '{{.State.ExitCode}}' "yaarian-set-rev2-a-$1-1")"; }
dc down 2>&1 | tail -1
for w in 0.3 0.8; do
  mem up -d --pull never --no-deps postgres >/dev/null 2>&1; sleep $w; took postgres "$w s"; mem down >/dev/null 2>&1
done
mem up -d --wait --pull never postgres redis 2>&1 | tail -1
for w in 0.0 0.3; do mem up -d --pull never --no-deps backend >/dev/null 2>&1; sleep $w; took backend "$w s"; done
mem down 2>&1 | tail -1
