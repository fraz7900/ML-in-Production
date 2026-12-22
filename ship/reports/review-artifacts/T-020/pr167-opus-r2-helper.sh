#!/usr/bin/env bash
# PR #167 round 2: helper refusal cases plus mutants of its new check, all with doubles (no phone, no container).
# Usage, from the worktree root: bash helper.sh
set -u
W="$PWD"
Y="$W/projects/yaarian"
H="$Y/apps/mobile/scripts/two-phone-run.sh"
S="$W/data/pr167r2"

STUBS='
adb() { echo "TRACE adb $*" >&9; [[ "$*" == *get-state* ]] && echo device; return 0; }
node() { echo v24.0.0; }
curl() { return 0; }
GOOD_ENV="LIVEKIT_CONFIG={\"rtc\":{\"force_tcp\":true,\"node_ip\":\"127.0.0.1\"}}"
GOOD_CMD="[\"--dev\",\"--node-ip\",\"127.0.0.1\"]"
docker() {
  case "$*" in
    "ps "*)
      case $CASE in
        dockerdown) return 1 ;;
        none) ;;
        wrongproject) [[ "$*" == *project=yaarian-two-phone* ]] || echo other ;;
        two) printf "aaa\nbbb\n" ;;
        *) echo aaa ;;
      esac ;;
    *Config.Env*) [[ $CASE == envfail ]] && return 1; [[ $CASE == nodeiponly || $CASE == base ]] && echo "LIVEKIT_CONFIG={}" || echo "$GOOD_ENV" ;;
    *Config.Cmd*) [[ $CASE == cmdfail ]] && return 1; [[ $CASE == forcetcponly || $CASE == base ]] && echo "[\"--dev\"]" || echo "$GOOD_CMD" ;;
  esac
}
source "$0"
'
for c in good base none wrongproject two dockerdown envfail cmdfail forcetcponly nodeiponly; do
  out="$(CASE=$c JAVA_HOME=/usr ANDROID_HOME=/usr /bin/bash -c "$STUBS" "$H" fakeA fakeB 9>&1 2>&1)"
  rc=$?
  # A write is a reverse call other than --list.
  w="$(printf '%s\n' "$out" | grep 'TRACE.* reverse ' | grep -vc -- --list)"
  echo "$c: rc=$rc adb_writes=$w | $(printf '%s\n' "$out" | grep -E 'FAIL|OK +LiveKit runs' | head -1 | cut -c1-120)"
done
# --clear must still work when docker is down.
CASE=dockerdown JAVA_HOME= ANDROID_HOME= /bin/bash -c "$STUBS" "$H" --clear fakeA fakeB 9>/dev/null >/dev/null 2>&1
echo "clear with docker down: rc=$?"

mutant() { # name, sed expression
  local d="$S/m-$1" rc
  mkdir -p "$d/infra" "$d/apps/mobile" "$d/services/backend/src" "$d/packages/shared/src"
  cp "$Y"/infra/*.yml "$d/infra/"
  cp -r "$Y/apps/mobile/docs" "$Y/apps/mobile/scripts" "$d/apps/mobile/"
  cp "$Y/services/backend/src/config.ts" "$d/services/backend/src/"
  cp "$Y/packages/shared/src/common.ts" "$d/packages/shared/src/"
  sed -i "$2" "$d/apps/mobile/scripts/two-phone-run.sh"
  cmp -s "$d/apps/mobile/scripts/two-phone-run.sh" "$H" && { echo "mutant $1: DID NOT APPLY"; return; }
  (cd "$d" && python3 -B apps/mobile/scripts/check_two_phone_run.py Helper >/dev/null 2>&1)
  rc=$?
  echo "mutant $1: suite rc=$rc"
}
mutant and_to_or "s/true'\* && \"\$lk_cmd\"/true'* || \"\$lk_cmd\"/" &
mutant accept_two "s/ || \[\[ \"\$lk_id\" == \*\$'\\\\n'\* \]\]//" &
mutant wrong_project 's/lk_project=yaarian-two-phone/lk_project=yaarian/' &
mutant always_ok 's/bad "LiveKit was NOT/ok "LiveKit was NOT/' &
mutant docker_err_ok 's/bad "could not ask docker/ok "could not ask docker/' &
wait
