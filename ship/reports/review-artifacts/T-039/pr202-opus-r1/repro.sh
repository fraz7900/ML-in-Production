#!/usr/bin/env bash
# Usage: REPRO_TMP=<existing scratch dir> repro.sh <projects/yaarian dir>
# Runs phone-test-livekit.sh copies against a docker double only, never the real docker.
# Prints PASS/FAIL per expected behaviour; exits 1 if any expectation fails.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
Y="$(cd "$1" && pwd)"
W="$(mktemp -d "${REPRO_TMP:?set REPRO_TMP}/pr202.XXXXXX")"
bad=0
ID="$(printf 'a%.0s' {1..64})"
ID2="$(printf 'b%.0s' {1..64})"

fresh() {
  T="$(mktemp -d "$W/t.XXXX")"
  mkdir -p "$T/y/scripts" "$T/y/infra" "$T/y/data" "$T/bin" "$T/f/c"
  cp "$Y/scripts/phone-test-livekit.sh" "$T/y/scripts/"
  cp "$Y/infra/docker-compose.phone-test.yml" "$T/y/infra/"
  cp "$HERE/docker-double.sh" "$T/bin/docker"
  printf '#!/bin/bash\nexit 1\n' > "$T/bin/node"  # every port is free
  printf '#!/bin/bash\n' > "$T/bin/sleep"         # no real waiting
  chmod +x "$T"/bin/*
  IDF="$T/y/data/phone-test-livekit.id"
}
put() { printf 'project=%s\nservice=livekit\nrunning=%s\nhealth=healthy\n' "$2" "$3" > "$T/f/c/$1"; }
run() {
  local action="$1"; shift
  OUT="$(env "$@" PATH="$T/bin:/usr/bin:/bin" FAKE_DIR="$T/f" FAKE_CID="$ID" \
    setsid -w /bin/bash "$T/y/scripts/phone-test-livekit.sh" "$action" 2>&1)"
  RC=$?
  echo "  $action -> exit $RC: ${OUT//$T/<tmp>}"
}
want() { if eval "$2"; then echo "  PASS $1"; else echo "  FAIL $1"; bad=1; fi; }
running() { grep -q 'running=true' "$T/f/c/$1"; }

echo "A. stop with a malformed ID file while the container runs"
fresh; put "$ID" yaarian-phone-test true; echo "${ID:0:12}" > "$IDF"; run stop X=1
want "A1 stop refuses with a non-zero exit" '[[ $RC -ne 0 ]]'
want "A2 stop does not claim that nothing runs" '[[ "$OUT" != *"Nothing runs"* ]]'

echo "B. Ctrl-C during start, when the container is already up"
fresh; run start FAKE_CTRL_C=1
echo "  running: $(running "$ID" && echo yes || echo no); ID file: $([[ -e "$IDF" ]] && echo present || echo absent)"
run stop X=1
want "B1 stop does not claim that nothing runs while it runs" '! { running "$ID" && [[ "$OUT" == *"Nothing runs"* ]]; }'
run start X=1
want "B2 the next start works or says how to go on" '[[ $RC -eq 0 || "$OUT" == *stop* ]]'

echo "C. stop from a second worktree, where no ID file exists"
fresh; put "$ID" yaarian-phone-test true; run stop X=1
want "C1 stop does not claim that nothing runs while it runs" '[[ "$OUT" != *"Nothing runs"* ]]'

echo "D. controls"
fresh; put "$ID2" yaarian true; echo "$ID2" > "$IDF"; run stop X=1
want "D1 a foreign container is refused and keeps running" '[[ $RC -ne 0 ]] && running "$ID2"'
fresh; run start FAKE_UP_FAIL=1
want "D2 a failed compose up exits non-zero and notes no ID" '[[ $RC -ne 0 && ! -e "$IDF" ]]'
run start X=1
want "D3 the start after it works" '[[ $RC -eq 0 ]]'
fresh; run start FAKE_HEALTH=starting
want "D4 the health timeout exits non-zero" '[[ $RC -ne 0 ]]'
run start X=1; run stop X=1
want "D5 stop still works after the timeout" '[[ $RC -eq 0 ]] && ! running "$ID"'
fresh; run start FAKE_HEALTH=unhealthy
want "D6 unhealthy exits non-zero" '[[ $RC -ne 0 ]]'
fresh; put "$ID" yaarian-phone-test false; run start X=1
want "D7 a stopped container without an ID file is started and noted" '[[ $RC -eq 0 && "$(cat "$IDF")" == "$ID" ]]'
run stop X=1; run stop X=1
want "D8 the second stop exits 0" '[[ $RC -eq 0 ]]'
fresh; echo "$ID2" > "$IDF"; run stop X=1
want "D9 the ID of a container that is gone is refused" '[[ $RC -ne 0 ]]'
fresh; run start X=1 & run start X=1; wait
want "D10 two starts at once leave one noted running container" 'running "$ID" && [[ "$(cat "$IDF")" == "$ID" ]]'

echo "docker verbs used:"; cat "$W"/t.*/f/trace | cut -d' ' -f2 | sort | uniq -c
exit "$bad"
