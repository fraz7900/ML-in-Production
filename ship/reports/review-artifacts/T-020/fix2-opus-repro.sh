#!/usr/bin/env bash
# Fresh Opus check of T-020 phase 2 fix pass 2 (57caad0). Run from the task worktree root with
# projects/yaarian dependencies installed (npm ci --ignore-scripts). Only scratch copies and fake adb change.
# Usage: bash fix2-opus-repro.sh [SHA]   (default HEAD)
set -u
SHA="${1:-HEAD}"
A=$(cd "$(dirname "$0")" && pwd)
D=$PWD/data/fix2-opus
export TMPDIR=$D/tmp
mkdir -p "$D/mut-age" "$D/mut-key" "$D/race" "$TMPDIR"
R=projects/yaarian
M=$R/apps/mobile

echo "== A. reviewer round-2 reproductions at $(git rev-parse --short "$SHA") (test_probe is expected to fail by design, see 204) =="
python3 -B "$A/p2-r2-astra-delta.py" 2>&1 | grep -E '^(test_|Ran|OK|FAILED|AssertionError)'

mutant() { # mutant DIR SED_EXPR: copy SHA files, apply SED to config.ts, run reviewer 102 and jest 102
  local dir=$1 expr=$2
  git archive "$SHA" "$M"/{docs/two-phone-run.md,scripts/two-phone-run.sh,scripts/check_two_phone_run.py,__tests__/twoPhoneRun.test.ts,package.json} \
    "$R"/{services/backend/src/config.ts,infra/docker-compose.yml,packages/shared/src/common.ts} | tar -x -C "$dir"
  for sub in "$R" "$M"; do [[ -L "$dir/$sub/node_modules" ]] || ln -s "$PWD/$sub/node_modules" "$dir/$sub/node_modules"; done
  sed -i "$expr" "$dir/$R/services/backend/src/config.ts"
  grep ROOM_CLEANUP_ALERT "$dir/$R/services/backend/src/config.ts"
  (cd "$dir" && python3 -B "$A/p2-r2-astra-runbook.py" Review.test_102 >/dev/null 2>&1; echo "  reviewer test_102 exit=$?")
  (cd "$dir" && python3 -B "$M/scripts/check_two_phone_run.py" Runbook.test_102 >/dev/null 2>&1; echo "  python port test_102 exit=$?")
  (cd "$dir/$M" && ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/twoPhoneRun.test.ts -t '102:' >/dev/null 2>&1; echo "  jest 102 exit=$?")
}
echo "== B1. 102 mutant: age default 60 -> 3 (all three must fail) =="
mutant "$D/mut-age" '/ROOM_CLEANUP_ALERT_AGE_SECONDS:/s/default(60)/default(3)/'
echo "== B2. 102 mutant: age threshold no longer readable (key renamed); reviewer and Python fail, jest passes on NaN =="
mutant "$D/mut-key" 's/ROOM_CLEANUP_ALERT_AGE_SECONDS:/ROOM_CLEANUP_ALERT_AGE_SECS:/'

echo "== C. a rule added between the --list check and the write is silently overwritten (no --no-rebind) =="
state=$D/race/rules
: > "$state"
harness=$(cat <<'EOF'
adb() {
  case "$3" in
    get-state) echo device ;;
    reverse)
      if [[ $4 == --list ]]; then
        grep "^$2 " "$RULES" | sed "s/^$2 /Usb /"
        # another tool adds its own rule on phone A right after the helper has looked
        [[ $2 == fakeB ]] && ! grep -q '^fakeA tcp:8081 ' "$RULES" && echo "fakeA tcp:8081 tcp:19000" >> "$RULES"
        return 0
      fi
      if [[ $4 == --remove ]]; then sed -i "/^$2 $5 /d" "$RULES"; return 0; fi
      if [[ $4 == --no-rebind ]]; then grep -q "^$2 $5 " "$RULES" && return 1; shift; fi
      sed -i "/^$2 $4 /d" "$RULES"; echo "$2 $4 $5" >> "$RULES" ;;
  esac
}
node() { echo v24.0.0; }
docker() { return 0; }
curl() { return 0; }
source "$0"
EOF
)
mkdir -p "$D/race/jdk/bin" && printf '#!/bin/sh\n' > "$D/race/jdk/bin/java" && chmod +x "$D/race/jdk/bin/java"
RULES=$state JAVA_HOME=$D/race/jdk ANDROID_HOME=$D/race PATH=/usr/bin:/bin \
  bash -c "$harness" "$M/scripts/two-phone-run.sh" fakeA fakeB >/dev/null 2>&1
echo "  setup exit=$?; phone A rules after setup:"; grep '^fakeA tcp:8081' "$state" | sed 's/^/    /'
if grep -q '^fakeA tcp:8081 tcp:19000' "$state"; then echo "  other tool's rule survived"; else echo "  other tool's rule (8081 -> 19000) was overwritten"; fi
grep -n 'reverse "tcp:' "$M/scripts/two-phone-run.sh" | sed 's/^/  write: /'
