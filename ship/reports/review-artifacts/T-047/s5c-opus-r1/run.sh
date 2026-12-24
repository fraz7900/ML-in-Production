#!/bin/bash
# run.sh TREE KEY [ENV=VALUE ...] [-- TREE KEY ...]   one after the other, one worker, no transformed code on disk
here=$(cd "$(dirname "$0")" && pwd)
one() {
  local tree=$1 key=$2 file name; shift 2
  case $key in
    1161) file=src/pr139-r2-repro.test.ts name=1161 ;;
    1421) file=src/pr139-r3-repro.test.ts name=1421 ;;
    reset) file=src/pr139-r3-repro.test.ts name="1141: the reset statements" ;;
    offer) file=src/consent-v3-routes.test.ts name="seals the offer expiry" ;;
    old1421) file=src/old-r3.test.ts name=1421 ;;
    oldoffer) file=src/old-routes.test.ts name="seals the offer expiry" ;;
    fix1421) file=src/fix-r3.test.ts name=1421 ;;
    fixreset) file=src/fix-r3.test.ts name="1141: the reset statements" ;;
    fixoffer) file=src/fix-routes.test.ts name="seals the offer expiry" ;;
    compare) file=src/compare.test.ts name="." ;;
    rounds) file=src/rounds.test.ts name="." ;;
    *) echo "unknown key $key"; return 1 ;;
  esac
  echo "=== $tree $key $*"
  (cd "$here/$tree/services/backend" && env "$@" timeout 200 ./../../node_modules/.bin/vitest run "$file" -t "$name" \
    --fsModuleCache=false --cache=false --maxWorkers=1 --no-color 2>&1) \
    | grep -E "NOTE|✓|×|Error:|Tests |too slow|No test" | grep -vE "^⎯" | cut -c1-420 | sort -u -s | head -24
}
args=()
for word in "$@"; do
  if [ "$word" = "--" ]; then one "${args[@]}"; args=(); else args+=("$word"); fi
done
one "${args[@]}"
