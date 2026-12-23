set -eu
export D="$(cd "$(dirname "$0")" && pwd)"
cd "$D/../../projects/yaarian/apps/mobile"
T=$(node -p 'JSON.stringify({"\\.[jt]sx?$":process.env.D+"/transform.cjs"})')
for CASE in "$@"; do
 export CASE
 result=0
 ../../node_modules/.bin/jest --runInBand --cacheDirectory="$D/mutation-cache" --transform="$T" --runTestsByPath __tests__/{pr200-*,sessionRenewSignOut,callRuntime,sessionStore,misc,unknownFields}.test.ts > "$D/$CASE.log" 2>&1 || result=$?
 echo "$CASE exit=$result"
 grep -E 'MUTATED|Tests:|^FAIL|^  ●' "$D/$CASE.log" | head -8
done
