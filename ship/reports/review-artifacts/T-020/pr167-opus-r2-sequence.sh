#!/usr/bin/env bash
# PR #167 round 2: the section B / step 14 sequence with review-only project names and ports.
# Usage, from the worktree root: bash seq.sh. Never touches projects yaarian or yaarian-two-phone. Removes nothing.
set -u
cd projects/yaarian || exit 1
export YAARIAN_LK_PORT=17880 YAARIAN_LK_TCP=17881 YAARIAN_LK_UDP=17882
S=(docker compose -p yaarian-r2-shared -f infra/docker-compose.yml --profile media)
P=(docker compose -p yaarian-r2-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media)
# Our output only: container ids shortened, compose progress cut to its last lines.
q() { echo "\$ $1"; shift; "$@" 2>&1 | tail -4 | cut -c1-230; echo "  rc=${PIPESTATUS[0]}"; }
state() { docker ps -a --filter label=com.docker.compose.project="$1" --format '{{.ID}} {{.Names}} {{.State}} {{.Ports}}'; }
answers() { curl -fsS -m 3 -o /dev/null http://127.0.0.1:17880 && echo "  signalling answers" || echo "  signalling DOES NOT answer"; }
healthy() { for _ in $(seq 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$1")" = healthy ] && { echo "  healthy"; return; }; sleep 1; done; echo "  NOT healthy"; }
passtwo() {
  LK="$(docker ps -q --filter label=com.docker.compose.project="$1" --filter label=com.docker.compose.service=livekit)"
  echo "  ids: $(printf '%s' "$LK" | grep -c .)"
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$LK" | grep -c '"force_tcp":true'
  docker inspect --format '{{json .Config.Cmd}}' "$LK" | grep -c -F '"--node-ip","127.0.0.1"'
  docker port "$LK" | grep -c udp
}

echo "== setup: shared role up"
q "shared up" "${S[@]}" up -d --no-deps livekit
echo "== Pass 2 against the base-only container (must be NO)"; passtwo yaarian-r2-shared
echo "== up of the override while the shared one still runs (step 3 forgotten)"
q "phone up" "${P[@]}" up -d --no-deps livekit
echo "== step 2 while running"; q "ps running" "${S[@]}" ps --status running -q livekit
echo "== step 3"; q "shared stop" "${S[@]}" stop livekit
echo "== step 2 repeated after step 3 (section B run a second time)"; q "ps running" "${S[@]}" ps --status running -q livekit
echo "== step 4"; q "phone up" "${P[@]}" up -d --no-deps livekit
healthy yaarian-r2-phone-livekit-1
echo "== Pass 2 (must be 1, 1, 0)"; passtwo yaarian-r2-phone
PID="$(docker ps -q --filter label=com.docker.compose.project=yaarian-r2-phone)"
echo "== step 4 repeated: same container?"; q "phone up" "${P[@]}" up -d --no-deps livekit
[ "$PID" = "$(docker ps -q --filter label=com.docker.compose.project=yaarian-r2-phone)" ] && echo "  same container"
echo "== base-only up during the run (must fail on the port)"
q "shared up" "${S[@]}" up -d --no-deps livekit
state yaarian-r2-shared; state yaarian-r2-phone; passtwo yaarian-r2-phone; answers
echo "== step 14 in the wrong order: shared start before phone stop"; q "shared start" "${S[@]}" start livekit
echo "== step 14"; q "phone stop" "${P[@]}" stop livekit
q "shared start" "${S[@]}" start livekit
healthy yaarian-r2-shared-livekit-1; answers; state yaarian-r2-shared; state yaarian-r2-phone
echo "== Pass 2 with no running phone container"; passtwo yaarian-r2-phone
echo "== end: stop our own"; q "shared stop" "${S[@]}" stop livekit
docker compose ls -a --format json | python3 -c 'import json,sys; [print(" ",p["Name"],p["Status"]) for p in json.load(sys.stdin)]'
