#!/bin/bash
# F-T-051-892: two silent name servers (documentation addresses), the README's start. The mount is seen only in this namespace.
# Usage: unshare -rm bash dns.sh
mount --bind /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3/resolv.conf /etc/resolv.conf || exit 9
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend || exit 9
start=$(date +%s%N)
env -i PATH="$PATH" DEPLOY_ENV=test DATABASE_URL=postgresql://u:p@db.marked.example:5432/x timeout -k 2 12 node dist/staff/waiting.js # pragma: allowlist secret
code=$?
echo "silent name servers under timeout: exit=$code after $(( ($(date +%s%N) - start) / 1000000 )) ms"
