#!/usr/bin/env bash
# In a fresh tracked checkout with Node 24, npm ci --ignore-scripts completed
# and all three images local. Run from repository root before any build or typecheck.
set -eu
cd projects/yaarian
test ! -e packages/shared/dist
flock -w 7000 /tmp/yaarian-tests-a.lock npm run try:server-set -- yaarian-backend:t051-h3a
