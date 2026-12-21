#!/bin/bash
# Run from repository root. Read-only Compose rendering and git history checks.
set -eu
case "$1" in
2441)
  cd projects/yaarian
  export COMPOSE_PROFILES=media YAARIAN_WEBHOOK_STACK=yaarian
  if result=$(docker compose -p "$YAARIAN_WEBHOOK_STACK" -f infra/docker-compose.yml -f infra/docker-compose.webhook.yml config --format json); then
    python3 -c 'import json,sys; c=json.load(sys.stdin); assert c["name"]!="yaarian" or c["services"]["livekit"]["network_mode"]!="host", "shared project renders with host LiveKit"' <<< "$result"
  fi ;;
2442)
  git diff 56c5ed6 0d62f49 -- '*.test.ts' | grep -E '^\+.*(ECONNREFUSED|rtc/validate|requested room does not exist|2403)' || { echo 'No refusal or admission repro in the tests-first patch'; exit 1; } ;;
*) exit 2 ;;
esac
