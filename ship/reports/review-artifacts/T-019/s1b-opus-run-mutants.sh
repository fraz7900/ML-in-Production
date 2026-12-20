#!/usr/bin/env bash
# T-019 slice 1b Opus second review: run the six T-019.1b tests against main's routes.ts and each mutant.
# Run from projects/yaarian/services/backend with YAARIAN_DB_TESTS=1 and the local stack up.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
FILE=src/calls/routes.ts
run() {
  local label="$1"
  local out
  out="$(npx vitest run src/backend.test.ts -t "T-019.1b" 2>&1)"
  echo "=== $label"
  echo "$out" | grep -E "^\s+(✓|×)|Tests +[0-9]" | sed 's/ [0-9]*ms$//'
  git checkout -q -- "$FILE"
}
git diff --quiet -- "$FILE" || { echo "routes.ts dirty, abort"; exit 2; }
git show origin/main:projects/yaarian/services/backend/src/calls/routes.ts > "$FILE.main"
mv "$FILE.main" "$FILE"
run "BASE origin/main routes.ts (tests at head)"
run "HEAD (no mutation)"
for m in "$@"; do
  python3 -I "$HERE/s1b-opus-mutate.py" "$FILE" "$m" || { git checkout -q -- "$FILE"; continue; }
  run "$m"
done
git diff --quiet -- "$FILE" && echo "routes.ts restored"
