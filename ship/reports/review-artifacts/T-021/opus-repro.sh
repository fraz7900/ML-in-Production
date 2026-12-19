#!/usr/bin/env bash
# T-021 round-1 Opus second review: reproductions. Run from projects/yaarian/ of a PR #28 checkout.
# Uses ONLY throwaway projects yaarian-t021repro-* on ports 4xxxx and tears down only those projects.
# Never touches the default `yaarian` project or the yaarian-postgres/redis/livekit containers.
# Usage: bash opus-repro.sh f102|f101|f103|f104
set -u
COMPOSE=infra/docker-compose.yml

f102() { # down -v without the media profile silently leaves LiveKit (ports bound) and the network. EXPECT FAIL today.
  local p=yaarian-t021repro-f102
  COMPOSE_PROFILES=media YAARIAN_PG_PORT=45432 YAARIAN_REDIS_PORT=46379 YAARIAN_LK_PORT=47880 \
    YAARIAN_LK_TCP=47881 YAARIAN_LK_UDP=47882 docker compose -p "$p" -f "$COMPOSE" up -d --wait >/dev/null
  # The README teardown line, run in a fresh shell where COMPOSE_PROFILES is not exported:
  env -u COMPOSE_PROFILES docker compose -p "$p" -f "$COMPOSE" down -v; local rc=$?
  local left; left=$(docker ps -aq --filter "label=com.docker.compose.project=$p")
  COMPOSE_PROFILES=media docker compose -p "$p" -f "$COMPOSE" down -v >/dev/null 2>&1  # cleanup own project
  if [ "$rc" -eq 0 ] && [ -n "$left" ]; then echo "FAIL F-T-021-102: down -v rc=0 but containers left: $left"; return 1; fi
  echo "PASS F-T-021-102"; }

f101() { # one-time switch-over: an old container_name stack is silently recreated by the first default `up`.
  # Simulated on a private project with a copy of main's compose whose container_name values and ports were renamed
  # (opus-main-compose-renamed.yml in this directory). EXPECT: README documents this; today it does not.
  local p=yaarian-t021repro-f101 old; old="$(dirname "$0")/opus-main-compose-renamed.yml"
  docker compose -p "$p" -f "$old" up -d --wait >/dev/null
  YAARIAN_PG_PORT=45432 YAARIAN_REDIS_PORT=46379 docker compose -p "$p" -f "$COMPOSE" up -d --wait 2>&1 | grep -E 'Recreate'
  COMPOSE_PROFILES=media YAARIAN_PG_PORT=45432 YAARIAN_REDIS_PORT=46379 YAARIAN_LK_PORT=47880 YAARIAN_LK_TCP=47881 \
    YAARIAN_LK_UDP=47882 docker compose -p "$p" -f "$COMPOSE" down -v >/dev/null 2>&1
  grep -qiE 'recreat|migrat|existing .*container' README.md && echo "PASS F-T-021-101" \
    || { echo "FAIL F-T-021-101: README has no switch-over note"; return 1; }; }

f103() { # test:m1 does not touch the stack: it passes with every URL pointed at a closed port.
  DATABASE_URL=postgres://x@127.0.0.1:1/x REDIS_URL=redis://127.0.0.1:1 LIVEKIT_URL=ws://127.0.0.1:1 npm run test:m1 \
    >/dev/null 2>&1 && { echo "FAIL F-T-021-103: test:m1 passed with no reachable stack (acceptance is vacuous)"; return 1; }
  echo "PASS F-T-021-103"; }

f104() { # README says the backend reads DATABASE_URL/REDIS_URL/LIVEKIT_URL; on main it reads only PORT.
  grep -rqE 'DATABASE_URL|REDIS_URL|LIVEKIT_URL' services/backend/src && echo "PASS F-T-021-104" \
    || { echo "FAIL F-T-021-104: services/backend/src reads none of the env URLs the README documents"; return 1; }; }

"${1:?usage: f102|f101|f103|f104}"
