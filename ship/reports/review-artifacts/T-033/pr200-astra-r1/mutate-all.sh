set -eu
export D="$(cd "$(dirname "$0")" && pwd)"
cd "$D/../../projects/yaarian/apps/mobile"
T=$(node -p 'JSON.stringify({"\\.[jt]sx?$":process.env.D+"/transform.cjs"})')
for CASE in "$@"; do
 export CASE
 result=0
 ../../node_modules/.bin/jest --runInBand --cacheDirectory="$D/mutation-cache" --transform="$T" --runTestsByPath $(cat "$D/tests.list") > "$D/all-$CASE.log" 2>&1 || result=$?
 echo "$CASE exit=$result"
 grep -E 'MUTATED|Tests:|^FAIL|^  ●' "$D/all-$CASE.log" | head -8
done
