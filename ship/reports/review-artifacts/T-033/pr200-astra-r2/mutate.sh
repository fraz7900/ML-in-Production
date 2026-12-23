set -eu
export TMPDIR="$PWD/data/run3"
cd projects/yaarian/apps/mobile
for CASE in "$@"; do
 export CASE
 log="$TMPDIR/$CASE.log"
 set -- $(cat "$TMPDIR/selected")
 if [ "$CASE" = base ] || [ "${SCRATCH:-}" = yes ]; then
 set -- "$TMPDIR/tests/delta.test.js"
 log="$TMPDIR/$CASE-extra.log"
 fi
 result=0
 ../../node_modules/.bin/jest --runInBand --roots "$PWD" "$TMPDIR/tests" --modulePaths "$PWD/../../node_modules" "$PWD" --transform "{\"^.+[.]([jt]sx?)$\":\"$TMPDIR/transform.cjs\"}" --runTestsByPath "$@" > "$log" 2>&1 || result=$?
 echo "$CASE status=$result"
 grep -E 'MUTATED|^Tests:|^  ●' "$log" | head -10
done
