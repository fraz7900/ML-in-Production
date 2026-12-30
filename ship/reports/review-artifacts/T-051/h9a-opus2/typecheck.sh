#!/bin/bash
# Typecheck without the old git-ignored scratch in services/backend/src/data. Run under the lock.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian || exit 9
echo "backend, errors outside src/data (tracked files and my two copies):"
npm run typecheck -w @yaarian/backend 2>&1 | grep "error TS" | grep -v "^src/data/" || echo "none"
echo "mobile:"
npm run typecheck -w @yaarian/mobile 2>&1 | tail -5
echo "mobile exit=${PIPESTATUS[0]}"
git status --short --ignored services/backend/src
