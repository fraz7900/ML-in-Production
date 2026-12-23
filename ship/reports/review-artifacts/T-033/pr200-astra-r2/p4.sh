set -eu
export TMPDIR="$PWD/data/run3"
cd projects/yaarian/apps/mobile
for CASE in base oldgeneration ; do
 export CASE
 log="$TMPDIR/$CASE-p4.log"
 result=0
 ../../node_modules/.bin/jest --runInBand --roots "$PWD" "$TMPDIR/tests" --modulePaths "$PWD/../../node_modules" "$PWD" --transform "{\"^.+[.]([jt]sx?)$\":\"$TMPDIR/transform.cjs\"}" --runTestsByPath "$TMPDIR/tests/p4.test.ts" -t 'P4 two' > "$log" 2>&1 || result=$?
 echo "$CASE status=$result"
 head -12 "$log"
done
