#!/bin/bash
# The database's NAME cannot be looked up because the name server does not answer. Built command, two heads.
# In a user and mount namespace of its own: only there /etc/resolv.conf is replaced. 192.0.2.1 is a documentation address.
# Usage: unshare -rm bash slow-dns.sh <resolv.conf> <backend folder>
set -u
mount --bind "$1" /etc/resolv.conf
cd "$2" || exit 9
start=$(date +%s%N)
env -i PATH="$PATH" DEPLOY_ENV=test DATABASE_URL=postgresql://u:p@db.marked.example:5432/x timeout 60 node dist/staff/waiting.js 2> >(while read -r word; do echo "word after $(( ($(date +%s%N) - start) / 1000000 )) ms: $word"; done)
code=$?
echo "exit=$code after $(( ($(date +%s%N) - start) / 1000000 )) ms"
sleep 0.2
