#!/bin/bash
# F-T-051-839 on the real set (a mistyped image name), then everything of mine is taken down. The volume stays.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/fresh/projects/yaarian || exit 1
source /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/server-fn.sh
sed -i 's/^YAARIAN_BACKEND_IMAGE=.*/YAARIAN_BACKEND_IMAGE=yaarian-backend:mistyped/' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus2/server.env
echo "=== mistyped image, without --pull never"; time server up -d --wait; echo "exit $?"
server ps -a --format '{{.Service}} {{.Status}}'
echo "=== down"; server down --remove-orphans 2>&1 | tail -3
docker compose -p yaarian-set-try-c61a77a9 down --remove-orphans
docker compose -p yaarian-set-try-8a386485 down --remove-orphans
docker ps -a --format '{{.Names}}' | grep -E 'rev2-o|set-try'
docker network ls --format '{{.Name}}' | grep -E 'rev2-o|set-try'
docker volume ls -q | grep rev2-o
