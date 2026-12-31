#!/usr/bin/env bash
# Takes down my own set and door (no volume option), removes my own image tags by full name, and shows what is left.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/h14-review2/lib.sh
LINES_MAX=2 try door down
LINES_MAX=2 try server down
for one in $(docker image ls --format '{{.Repository}}:{{.Tag}}' "$P") yaarian-backend:h14-rev2-o-next; do
  LINES_MAX=1 try docker image rm "$one"
done
note "left with my names (nothing should follow)"
docker ps -a --format '{{.Names}}' | grep guide-rev2-o
docker network ls --format '{{.Name}}' | grep guide-rev2-o
docker volume ls --format '{{.Name}}' | grep guide-rev2-o
docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E 'guide-rev2-o|h14-rev2-o'
ss -ltn | grep -E ':27(79[0-9]|80[0-9]|81[0-9]) '
note "volumes in all, lock files of my project"
docker volume ls -q | wc -l
ls -la /run/lock | grep guide-rev2-o
