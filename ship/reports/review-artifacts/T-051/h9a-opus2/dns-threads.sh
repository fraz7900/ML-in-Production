#!/bin/bash
# F-T-051-892: what the process waits for after it has said its word. Usage: unshare -rm bash dns-threads.sh
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/h9a-opus2
mount --bind "$S/resolv.conf" /etc/resolv.conf || exit 9
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 9
DEPLOY_ENV=test DATABASE_URL=postgresql://u:p@db.marked.example:5432/x node dist/staff/waiting.js &
pid=$!
sleep 5
echo "5 s after the start:"
for task in /proc/"$pid"/task/*; do echo "  $(basename "$task") $(cat "$task/comm") wchan=$(cat "$task/wchan") syscall=$(cut -d' ' -f1 "$task/syscall")"; done
wait "$pid"
echo "exit=$?"
