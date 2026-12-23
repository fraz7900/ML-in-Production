set -eu
cd projects/yaarian/apps/mobile
for guard in register save opened failure generation; do
  log="../../../../data/astra200r3/$guard.log"
  if GUARD="$guard" ../../node_modules/.bin/jest --runInBand --transform '{"^.+[.]tsx?$":"<rootDir>/../../../../data/astra200r3/transform.cjs"}' --runTestsByPath __tests__/pr200-r3-d294.test.ts > "$log" 2>&1; then
    echo "SURVIVED $guard"
  else
    echo "$guard"
    grep -E '●|Tests: ' "$log" | head -6
  fi
done
