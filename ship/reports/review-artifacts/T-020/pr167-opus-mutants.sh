#!/usr/bin/env bash
# Mutation + environment checks for check_two_phone_run.py (PR #167).
# Usage, from the worktree root: bash pr167-opus-mutants.sh
# Works on copies in data/pr167 (git-ignored); starts no container.
set -u
W="$PWD"
Y="$W/projects/yaarian"
S="$W/data/pr167"
T=apps/mobile/scripts/check_two_phone_run.py
unset YAARIAN_LK_PORT YAARIAN_LK_TCP YAARIAN_LK_UDP YAARIAN_PG_PORT YAARIAN_REDIS_PORT

run() { # name, file, sed expression
  local d="$S/$1" out rc
  mkdir -p "$d/infra" "$d/apps/mobile"
  cp "$Y"/infra/*.yml "$d/infra/"
  cp -r "$Y/apps/mobile/docs" "$Y/apps/mobile/scripts" "$d/apps/mobile/"
  # The full suite also reads these two sources; without them it errors for an unrelated reason.
  mkdir -p "$d/services/backend/src" "$d/packages/shared/src"
  cp "$Y/services/backend/src/config.ts" "$d/services/backend/src/"
  cp "$Y/packages/shared/src/common.ts" "$d/packages/shared/src/"
  if [ -n "$3" ]; then
    sed -i "$3" "$d/$2"
    if cmp -s "$d/$2" "$Y/$2"; then echo "$1: MUTATION DID NOT APPLY"; return; fi
  fi
  out="$(cd "$d" && python3 -B "$T" $4 2>&1)"
  rc=$?
  echo "$1: rc=$rc $(printf '%s\n' "$out" | grep -E '^(FAIL|ERROR):' | cut -d' ' -f2 | sort -u | tr '\n' ' ')"
}

O=infra/docker-compose.two-phone.yml
B=infra/docker-compose.yml
C=TwoPhoneCompose
run control $O '' $C &
run control_FULL_SUITE $O '' '' &
run udp_republished $O '$a\      - "127.0.0.1:7882:7882/udp"' $C &
run override_tag_lost $O 's/ports: !override/ports:/' $C &
run node_ip_flag_gone $O 's/"--node-ip", "127.0.0.1", //' $C &
run node_ip_cfg_gone $O 's/,"node_ip":"127.0.0.1"//' $C &
run force_tcp_gone $O 's/"force_tcp":true,//' $C &
run non_loopback $O 's/"127.0.0.1:${YAARIAN_LK_TCP/"0.0.0.0:${YAARIAN_LK_TCP/' $C &
run no_host_ip $O 's/"127.0.0.1:${YAARIAN_LK_TCP/"${YAARIAN_LK_TCP/' $C &
wait
run auto_create_on $O 's/"auto_create":false/"auto_create":true/' $C &
run lk_tcp_hardcoded $O 's/${YAARIAN_LK_TCP:-7881}/7881/' $C &
run keys_changed $O 's/devkey: secret/otherkey: other/' $C &
run base_node_ip $B 's/"--dev", /"--dev", "--node-ip", "127.0.0.1", /' $C &
run base_udp_gone $B '/YAARIAN_LK_UDP/d' $C &
run base_pg_public $B 's/"127.0.0.1:${YAARIAN_PG/"0.0.0.0:${YAARIAN_PG/' $C &
run base_image_changed $B 's/livekit-server:v1.14.1/livekit-server:latest/' $C &
run doc_override_dropped_FULL_SUITE apps/mobile/docs/two-phone-run.md 's/ -f infra\/docker-compose.two-phone.yml//g' '' &
wait

echo "== unmodified files with the ports recommended by projects/yaarian/README.md =="
cd "$Y" || exit 1
YAARIAN_LK_PORT=17880 YAARIAN_LK_TCP=17881 YAARIAN_LK_UDP=17882 python3 -B "$T" $C 2>&1 |
  grep -E '^(FAIL|ERROR|Ran|OK|First diff)' | cut -c1-160
