#!/usr/bin/env bash
# Builds the backend of this folder's head and three images of my own from it (head, next, fresh). Nothing is fetched.
set -euo pipefail
root=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus
here=$root/data/h14-review2
cd "$root/projects/yaarian/services/backend"
npm run build
mkdir -p "$here/image/dist"
cp -r dist/. "$here/image/dist/"
for note in head next fresh; do
  docker build -q --network none --pull=false --build-arg "NOTE=$note" -t "yaarian-backend:h14-rev2-o-$note" "$here/image"
done
grep -c port_in_use dist/index.js dist/app.js || true
docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' yaarian-backend
