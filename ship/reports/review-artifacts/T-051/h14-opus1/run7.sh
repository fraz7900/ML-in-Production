#!/usr/bin/env bash
# Postgres's port held; psql's history; then everything of mine is taken down (no volume option) and what is left is shown.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
note "Postgres's port held by another program while the set is stopped"
node "$here/hold.mjs" 27700 & holder=$!
sleep 1
LINES_MAX=3 try server up -d --wait
try server ps -a --format 'table {{.Service}}\t{{.Status}}'
LINES_MAX=2 try server logs --since 1m postgres redis backend
kill "$holder"
LINES_MAX=2 try server up -d --wait
note "the README's statement and psql's history"
node "$here/history.mjs"
note "take down"
LINES_MAX=2 try door down
LINES_MAX=2 try server down
for one in $(docker image ls --format '{{.Repository}}:{{.Tag}}' "$P") yaarian-backend:h14-rev-o-head; do LINES_MAX=1 try docker rmi "$one"; done
note "left with my names"
docker ps -a --format '{{.Names}}' | grep guide-rev-o
docker network ls --format '{{.Name}}' | grep guide-rev-o
docker volume ls --format '{{.Name}}' | grep guide-rev-o
docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E 'guide-rev-o|h14-rev-o'
echo "volumes made since 22:40 today:"
docker volume ls -q | xargs -r docker volume inspect -f '{{.CreatedAt}} {{.Name}}' | grep -E '2026-12-30T(22:[45]|23)|2026-12-31'
ss -ltn | grep -E ':277[0-2][0-9] '
echo "end"
