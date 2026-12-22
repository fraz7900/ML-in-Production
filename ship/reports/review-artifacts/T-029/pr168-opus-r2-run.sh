#!/usr/bin/env bash
# usage: run.sh old|new|alt VARIANT... ; one line per file, full output in logs/
S=$(cd "$(dirname "$0")" && pwd)
w=$1
shift
case $w in
  old) F="old-d222 old-r2" ;;
  new) F="pr159-d222-opus pr159-r2-astra" ;;
  alt) F="alt-d222 alt-r2" ;;
esac
for v in "$@"; do
  cd "$S/services/$v" || exit 2
  for f in $F; do
    L="$S/logs/$v-$w-$f.log"
    YAARIAN_DB_TESTS=1 NO_COLOR=1 "$S/node_modules/.bin/vitest" run --reporter=verbose --no-file-parallelism "src/$f.test.ts" > "$L" 2>&1
    echo "$v $f: $(grep -E '^ *(✓|×)' "$L" | grep -oE '✓|×|1783 [a-z]+' | tr '\n' ' ')| $(grep -E 'AssertionError|Error:' "$L" | sort -u | head -2 | cut -c1-230 | tr '\n' '~')"
  done
done
