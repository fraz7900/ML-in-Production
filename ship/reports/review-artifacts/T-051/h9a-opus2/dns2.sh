#!/bin/bash
# F-T-051-892. Four starts at once while the one name server is silent. The mount is seen only in this namespace.
# Usage: unshare -rm bash dns2.sh
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/h9a-opus2
mount --bind "$S/resolv.conf" /etc/resolv.conf || exit 9
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 9
one() { # name, entry, host and port
  local start word code
  start=$(date +%s%N)
  word=$(env -i PATH="$PATH" DEPLOY_ENV=test DATABASE_URL="postgresql://yaarian:wrong@$3/yaarian" timeout 40 node "dist/staff/$2" 2>&1 >/dev/null)
  code=$?
  echo "$1: exit=$code word=$word after $(( ($(date +%s%N) - start) / 1000000 )) ms"
}
one "round 1 head, host name" waiting-r1.js db.marked.example:5432 &
one "this head, host name" waiting.js db.marked.example:5432 &
one "this head, 127.0.0.1" waiting.js 127.0.0.1:5433 &
one "this head, localhost" waiting.js localhost:5433 &
# What the process waits for after it has said its word.
env -i PATH="$PATH" DEPLOY_ENV=test DATABASE_URL=postgresql://u:p@db.marked.example:5432/x timeout 40 node dist/staff/waiting.js 2>/dev/null &
sleep 5
pid=$(pgrep -P $! node)
echo "threads 5 s after the start (main thread first), the word was said at 2.7 s:"
for task in /proc/"$pid"/task/*; do echo "  $(basename "$task") $(cat "$task/comm") wchan=$(cat "$task/wchan") syscall=$(cut -d' ' -f1 "$task/syscall")"; done
wait
