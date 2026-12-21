#!/bin/bash
# Fresh worktree, immediately after npm ci --ignore-scripts, before building shared.
set -eu
cd projects/yaarian
export YAARIAN_WEBHOOK_STACK='' YAARIAN_LK_PORT=31840 YAARIAN_LK_UDP=31842 YAARIAN_WEBHOOK_PORT=31843
npm test -w @yaarian/backend -- src/webhook-stack.test.ts || echo 'Standalone discovery failed'
npm run build:shared
npm test -w @yaarian/backend -- src/webhook-stack.test.ts
